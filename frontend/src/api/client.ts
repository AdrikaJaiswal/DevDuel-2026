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
import type { Session } from './types'

const DEFAULT_TIMEOUT_MS = 20_000

export interface RequestOptions {
  signal?: AbortSignal
  validate?: (data: unknown) => boolean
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
  expires: number
  pending?: Promise<unknown>
}

function newUuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (byte, i) =>
    ([4, 6, 8, 10].includes(i) ? '-' : '') + byte.toString(16).padStart(2, '0'),
  ).join('')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// Match retries independent of object key order. Snapshot the actual wire body.
function canonical(value: object): string {
  return JSON.stringify(value, (_, child: unknown) =>
    isRecord(child) ? Object.fromEntries(Object.entries(child).sort(([a], [b]) => a.localeCompare(b))) : child,
  )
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

function unreadable(status: number): ApiError {
  return new ApiError({
    code: 'UNPARSEABLE',
    status,
    message: 'Unexpected response. Refresh to check what happened.',
  })
}

export class ApiClient {
  #csrfToken: string | null = null
  #userId: string | null = null
  #epoch = 0
  #requests = new Set<AbortController>()
  #writes = new Map<string, RegistryEntry>()
  #retryAt = new Map<string, number>()
  #hooks: ClientHooks
  #fetch: FetchLike

  constructor(hooks: ClientHooks = {}, fetchImpl?: FetchLike) {
    this.#hooks = hooks
    this.#fetch = fetchImpl ?? ((input, init) => fetch(input, init))
  }

  get csrfToken(): string | null {
    return this.#csrfToken
  }

  adoptSession(session: Session): void {
    const id = session.user?.id ?? null
    if (!id || id !== this.#userId) this.reset()
    this.#csrfToken = session.csrfToken
    this.#userId = id
  }

  reset(): void {
    this.#epoch++
    for (const request of this.#requests) request.abort()
    this.#requests.clear()
    this.#csrfToken = null
    this.#userId = null
    this.#writes.clear()
    this.#retryAt.clear()
  }

  #assertCurrent(epoch: number): void {
    if (epoch !== this.#epoch) {
      throw new ApiError({ code: 'LOGIN_REQUIRED', message: 'Your session has changed.' })
    }
  }

  #checkRate(route: string): void {
    const wait = (this.#retryAt.get(route) ?? 0) - Date.now()
    if (wait > 0) {
      const seconds = Math.ceil(wait / 1000)
      throw new ApiError({ code: 'LIMITED', status: 429, retryAfterSeconds: seconds,
        message: `Try again in ${seconds} seconds.` })
    }
  }

  async get<T>(path: string, options: RequestOptions = {}): Promise<T> {
    this.#checkRate('GET' + path)
    return this.#execute<T>(path, options)
  }

  async post<T>(path: string, body: object, options: RequestOptions = {}): Promise<T> {
    const auth = path === '/auth/login' || path === '/auth/logout'
    if (!auth && !options.intent) {
      throw new ApiError({ code: 'UNKNOWN', message: 'A write needs an intent for its Idempotency-Key.' })
    }
    if (!this.#csrfToken) {
      throw new ApiError({ code: 'CSRF', message: 'Refresh your session first.' })
    }
    if (navigator.onLine === false) {
      throw new ApiError({ code: 'NETWORK', message: 'You are offline. Reconnect before trying again.' })
    }
    this.#checkRate('POST' + path)
    if (auth) return this.#execute<T>(path, options, JSON.stringify(body))

    const epoch = this.#epoch
    const wire = canonical(body)
    // Never keep plaintext receipt digits in the retry registry.
    const fingerprint = path.endsWith('/verify')
      ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(wire))))
      : wire
    this.#assertCurrent(epoch)
    const id = JSON.stringify([this.#userId, path, options.intent, fingerprint])
    for (const [name, entry] of this.#writes) {
      if (!entry.pending && entry.expires <= Date.now()) this.#writes.delete(name)
    }
    const entry = this.#writes.get(id) ?? { key: newUuid(), expires: Date.now() + 86_400_000 }
    if (entry.pending) return entry.pending as Promise<T>
    this.#writes.set(id, entry)
    const pending = this.#execute<T>(path, options, wire, entry.key)
    entry.pending = pending
    let resolved = false
    try {
      const result = await pending
      resolved = true
      return result
    } catch (error) {
      resolved = error instanceof ApiError && error.definitive && error.code !== 'CSRF'
      throw error
    } finally {
      if (this.#writes.get(id) === entry) {
        delete entry.pending
        if (resolved) this.#writes.delete(id)
      }
    }
  }

  async #execute<T>(path: string, options: RequestOptions, body?: string, key?: string): Promise<T> {
    const method = body === undefined ? 'GET' : 'POST'
    const route = method + path
    const epoch = this.#epoch
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      if (this.#csrfToken) headers['X-CSRFToken'] = this.#csrfToken
      if (key) headers['Idempotency-Key'] = key
    }
    const controller = new AbortController()
    this.#requests.add(controller)
    const abort = () => controller.abort()
    const timer = setTimeout(abort, DEFAULT_TIMEOUT_MS)
    options.signal?.addEventListener('abort', abort, { once: true })
    let response: Response
    let payload: unknown
    try {
      if (options.signal?.aborted) throw new Error()
      response = await this.#fetch(`/api/v1${path}${buildQuery(options.query)}`, {
        method, headers, credentials: 'include', cache: 'no-store', signal: controller.signal,
        ...(body === undefined ? {} : { body }),
      })
      payload = await response.json().catch(() => null)
      if (controller.signal.aborted) throw new Error()
    } catch {
      this.#assertCurrent(epoch)
      throw new ApiError({ code: 'NETWORK', message: controller.signal.aborted
        ? 'Request timed out or was cancelled. Check the latest state before retrying.'
        : 'Could not reach PINGO. Nothing has been confirmed.' })
    } finally {
      this.#requests.delete(controller)
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
    }
    this.#assertCurrent(epoch)
    const envelope = isRecord(payload) ? payload : {}
    const validTime = typeof envelope.serverTime === 'string' && Number.isFinite(Date.parse(envelope.serverTime))
    if (validTime) this.#hooks.onServerTime?.(String(envelope.serverTime))
    if (!response.ok) {
      const raw = isRecord(envelope.error) ? envelope.error : {}
      const code: ApiErrorCode = isApiErrorCode(raw.code) ? raw.code : 'UNKNOWN'
      const retry = parseRetryAfter(response.headers.get('Retry-After'))
      if (retry) this.#retryAt.set(route, Date.now() + retry * 1000)
      const publicRoute = ['/auth/session', '/auth/login', '/health'].includes(path)
      if (response.status === 401 && !publicRoute) this.#hooks.onUnauthenticated?.()
      if (method === 'POST' && response.status === 403 && code === 'CSRF') this.#hooks.onCsrfFailure?.()
      const fields = isRecord(raw.fields)
        ? Object.fromEntries(Object.entries(raw.fields).filter((pair): pair is [string, string] => typeof pair[1] === 'string'))
        : {}
      throw new ApiError({
        code, status: response.status, fields, retryAfterSeconds: retry,
        message: code !== 'UNKNOWN' && typeof raw.message === 'string' && response.status < 500
          ? raw.message
          : 'PINGO is unavailable. Refresh to check the latest state.',
      })
    }
    if (![200, 201].includes(response.status) || !validTime || !envelope.data || typeof envelope.data !== 'object' || 'error' in envelope) {
      throw unreadable(response.status)
    }
    if (options.validate && !options.validate(envelope.data)) throw unreadable(response.status)
    return envelope.data as T
  }
}
