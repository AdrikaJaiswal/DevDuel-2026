/**
 * Transport layer.
 *
 * Owns exactly the things the contract makes the transport's job:
 *   - relative same-origin paths, credentials on every request
 *   - the in-memory CSRF token, refreshed after login and logout
 *   - {data, serverTime} / {error, serverTime} envelope parsing
 *   - one Idempotency-Key per deliberate intent, reused only while a write is
 *     unconfirmed
 *   - no overlapping identical writes
 *   - reporting serverTime so display never depends on the local clock
 *
 * It deliberately does not know about quests, runs or roles. No sender, actor
 * or role is ever attached to a request.
 */

import { ApiError, isApiErrorCode, type ApiErrorCode } from './errors'
import type { Envelope, ErrorEnvelope, Session } from './types'

const DEFAULT_TIMEOUT_MS = 20_000

export interface RequestOptions {
  signal?: AbortSignal
  /** Query parameters. Only keys the endpoint declares. */
  query?: Record<string, string | number | undefined>
  /**
   * Stable name for this deliberate intent, required on every write except
   * auth. The same name with the same body reuses its Idempotency-Key; a new
   * intent gets a new name.
   */
  intent?: string
}

export interface ClientHooks {
  /** Called with every serverTime so display uses the server clock. */
  onServerTime?: (serverTime: string) => void
  /** Called when the server says an existing session is gone mid-flow. */
  onUnauthenticated?: () => void
  /** Called on 403 CSRF so the caller can refresh the bootstrap and retry. */
  onCsrfFailure?: () => void
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

interface RegistryEntry {
  key: string
  fingerprint: string
}

function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  // Fallback for test environments without crypto.randomUUID.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/** Order-independent so a key survives a retry that rebuilt the object. */
function fingerprint(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(fingerprint).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${k}:${fingerprint(v)}`).join(',')}}`
}

function buildQuery(query: RequestOptions['query']): string {
  if (!query) return ''
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    // Skip undefined so an absent filter is absent, not "undefined".
    if (value === undefined) continue
    params.append(key, String(value))
  }
  const rendered = params.toString()
  return rendered ? `?${rendered}` : ''
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null
  const seconds = Number(header)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

function combineSignals(a?: AbortSignal, b?: AbortSignal): AbortSignal | undefined {
  if (!a) return b
  if (!b) return a
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([a, b])
  // Older runtimes: a single signal is better than none.
  return a
}

export class ApiClient {
  #csrfToken: string | null = null
  #userId: string | null = null
  /** intent registry, scoped to user + method + path as the contract requires. */
  #writes = new Map<string, RegistryEntry>()
  #inFlight = new Map<string, Promise<unknown>>()
  #hooks: ClientHooks

  constructor(hooks: ClientHooks = {}, fetchImpl?: FetchLike) {
    this.#hooks = hooks
    this.#fetch = fetchImpl ?? ((input, init) => fetch(input, init))
  }

  #fetch: FetchLike

  // --- session state ------------------------------------------------------

  get csrfToken(): string | null {
    return this.#csrfToken
  }

  /**
   * Adopt the bootstrap session. Called once on load and again after every
   * login and logout, which is when the token must be replaced. Nothing here
   * touches localStorage: credentials live in the server-managed cookie and the
   * token lives in this closure.
   */
  adoptSession(session: Session): void {
    this.#csrfToken = session.csrfToken
    this.#userId = session.user?.id ?? null
    // A different account invalidates the previous account's write intents.
    this.#writes.clear()
    this.#inFlight.clear()
  }

  /** Drop all private transport state. Used on logout and account change. */
  reset(): void {
    this.#csrfToken = null
    this.#userId = null
    this.#writes.clear()
    this.#inFlight.clear()
  }

  // --- reading ------------------------------------------------------------

  async get<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return this.#request<T>('GET', path, undefined, options)
  }

  // --- writing ------------------------------------------------------------

  /**
   * `body` is required, including for actions with no payload: pass {}. The
   * server rejects unknown fields and expects an explicit JSON object.
   */
  async post<T>(path: string, body: object, options: RequestOptions = {}): Promise<T> {
    if (!options.intent) {
      throw new ApiError({
        code: 'UNKNOWN',
        message: 'A write needs a stable intent name for its Idempotency-Key.',
      })
    }
    return this.#request<T>('POST', path, body, options)
  }

  // --- internals ----------------------------------------------------------

  async #request<T>(
    method: 'GET' | 'POST',
    path: string,
    body: object | undefined,
    options: RequestOptions,
  ): Promise<T> {
    const url = `/api/v1${path}${buildQuery(options.query)}`
    const isWrite = method === 'POST'
    const registryId = isWrite
      ? `${this.#userId ?? 'anon'}|${method}|${path}|${options.intent}`
      : ''

    let idempotencyKey: string | undefined
    if (isWrite) {
      const existing = this.#writes.get(registryId)
      const nextFingerprint = fingerprint(body)
      if (existing && existing.fingerprint === nextFingerprint) {
        // Same deliberate intent, same payload: an uncertain retry reuses the key.
        idempotencyKey = existing.key
      } else {
        if (existing) {
          // The intent changed. A new intent earns a new key; reusing the old
          // one would collide as KEY_REUSED.
          this.#writes.delete(registryId)
        }
        idempotencyKey = newUuid()
        this.#writes.set(registryId, { key: idempotencyKey, fingerprint: nextFingerprint })
      }

      // A second tap on the same intent waits for the first rather than
      // spending twice. The screens also disable their buttons while busy, so
      // this is a backstop, not the primary guard.
      const alreadyRunning = this.#inFlight.get(registryId)
      if (alreadyRunning) return alreadyRunning as Promise<T>
    }

    const exec = this.#execute<T>(method, path, url, body, options, idempotencyKey, registryId)

    if (isWrite) {
      const tracked = exec.finally(() => {
        this.#inFlight.delete(registryId)
      })
      this.#inFlight.set(registryId, tracked)
      return tracked
    }

    return exec
  }

  async #execute<T>(
    method: 'GET' | 'POST',
    path: string,
    url: string,
    body: object | undefined,
    options: RequestOptions,
    idempotencyKey: string | undefined,
    registryId: string,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' }

    if (method === 'POST') {
      headers['Content-Type'] = 'application/json'
      // Every POST carries CSRF, including login. There is no token yet on the
      // very first anonymous bootstrap, which the server accepts for that route.
      if (this.#csrfToken) headers['X-CSRFToken'] = this.#csrfToken
      if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
    }

    const timeout =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
        : undefined
    const init: RequestInit = {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
    }
    const signal = combineSignals(options.signal, timeout)
    // Only set the signal when there is one: RequestInit allows null, not undefined.
    if (signal) init.signal = signal
    if (body !== undefined) init.body = JSON.stringify(body)

    let response: Response
    try {
      response = await this.#fetch(url, init)
    } catch {
      // No response at all. The write may well have landed, so this is
      // deliberately vague: the reason never reaches the screen or a log.
      throw new ApiError({
        code: 'NETWORK',
        message: 'Could not reach PINGO. Nothing has been confirmed.',
      })
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      // Unparseable body: treat identically to no response.
      throw new ApiError({
        code: 'UNPARSEABLE',
        message: 'PINGO returned something unreadable. Nothing has been confirmed.',
        status: response.status,
      })
    }

    if (!response.ok) {
      const envelope = payload as Partial<ErrorEnvelope> | undefined
      const raw = envelope?.error
      const code: ApiErrorCode =
        raw && isApiErrorCode(raw.code) ? raw.code : 'UNKNOWN'
      const error = new ApiError({
        code,
        message: raw?.message ?? 'PINGO could not complete that action.',
        status: response.status,
        fields: raw?.fields ?? {},
        retryAfterSeconds: parseRetryAfter(response.headers.get('Retry-After')),
      })

      // Auth routes answer their own 401/403. A failed login is a wrong
      // password, not an expired session, and must not clear the app.
      const authRoute = path.startsWith('/auth/')
      if (!authRoute) {
        if (response.status === 401) this.#hooks.onUnauthenticated?.()
        if (response.status === 403 && raw?.code === 'CSRF') this.#hooks.onCsrfFailure?.()
      }
      // A definitive answer resolves the intent, so the next deliberate attempt
      // mints a fresh key. An unconfirmed one keeps it for a like-for-like retry.
      if (error.definitive) this.#writes.delete(registryId)
      throw error
    }

    const envelope = payload as Partial<Envelope<T>> | undefined
    if (!envelope || !('data' in envelope) || !('serverTime' in envelope)) {
      throw new ApiError({
        code: 'UNPARSEABLE',
        message: 'PINGO returned an unexpected shape. Nothing has been confirmed.',
        status: response.status,
      })
    }

    this.#hooks.onServerTime?.(envelope.serverTime)
    if (method === 'POST') this.#writes.delete(registryId)
    return envelope.data
  }
}