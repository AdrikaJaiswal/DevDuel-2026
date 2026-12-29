/**
 * Error classification.
 *
 * One place turns a server code into a user-facing consequence, so a screen can
 * never decide on its own that a 409 means "just try again". The contract's
 * handling table is the source: refetch before offering a new action on
 * 409/410, respect Retry-After on 429, refresh the session on CSRF failure.
 */

export type ApiErrorCode =
  | 'INVALID'
  | 'LOGIN_REQUIRED'
  | 'CSRF'
  | 'FORBIDDEN'
  | 'SELF'
  | 'NOT_FOUND'
  | 'FULL'
  | 'TAKEN'
  | 'DUPLICATE'
  | 'RUN_EXISTS'
  | 'CLOSED'
  | 'INVALID_STATE'
  | 'KEY_REUSED'
  | 'CODE_ALREADY_ISSUED'
  | 'CODE_INVALID'
  | 'ON_HOLD'
  | 'EXPIRED'
  | 'CODE_EXPIRED'
  | 'LIMITED'
  | 'UNAVAILABLE'
  // NETWORK: no HTTP response at all — offline, DNS, aborted. The write may
  // well have landed, so it is unconfirmed.
  | 'NETWORK'
  // UNPARSEABLE: a response we could not read. Equally unconfirmed.
  | 'UNPARSEABLE'
  | 'UNKNOWN'

export type ErrorKind =
  | 'field'
  | 'auth'
  | 'permission'
  | 'conflict'
  | 'gone'
  | 'throttle'
  | 'unavailable'
  | 'unconfirmed'

const KIND_BY_CODE: Record<ApiErrorCode, ErrorKind> = {
  INVALID: 'field',
  LOGIN_REQUIRED: 'auth',
  CSRF: 'auth',
  FORBIDDEN: 'permission',
  SELF: 'permission',
  NOT_FOUND: 'permission',
  FULL: 'conflict',
  TAKEN: 'conflict',
  DUPLICATE: 'conflict',
  RUN_EXISTS: 'conflict',
  CLOSED: 'conflict',
  INVALID_STATE: 'conflict',
  KEY_REUSED: 'conflict',
  CODE_ALREADY_ISSUED: 'conflict',
  CODE_INVALID: 'conflict',
  ON_HOLD: 'conflict',
  EXPIRED: 'gone',
  CODE_EXPIRED: 'gone',
  LIMITED: 'throttle',
  UNAVAILABLE: 'unavailable',
  NETWORK: 'unconfirmed',
  UNPARSEABLE: 'unconfirmed',
  UNKNOWN: 'unconfirmed',
}

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly kind: ErrorKind
  readonly status: number | null
  readonly fields: Record<string, string>
  readonly retryAfterSeconds: number | null
  /** True when the server may or may not have applied the write. */
  readonly unconfirmed: boolean

  constructor(init: {
    code: ApiErrorCode
    message: string
    status?: number | null
    fields?: Record<string, string>
    retryAfterSeconds?: number | null
  }) {
    super(init.message)
    this.name = 'ApiError'
    this.code = init.code
    this.kind = KIND_BY_CODE[init.code] ?? 'unconfirmed'
    this.status = init.status ?? null
    this.fields = init.fields ?? {}
    this.retryAfterSeconds = init.retryAfterSeconds ?? null
    this.unconfirmed = this.kind === 'unconfirmed' || (this.status ?? 0) >= 500
  }

  /**
   * Whether this code definitively came back from the server. A definitive
   * answer resolves the intent, so the next deliberate attempt earns a fresh
   * Idempotency-Key. An unconfirmed one must reuse the original key.
   */
  get definitive(): boolean {
    return !this.unconfirmed
  }
}

const KNOWN_CODES = new Set<ApiErrorCode>(Object.keys(KIND_BY_CODE) as ApiErrorCode[])

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === 'string' && KNOWN_CODES.has(value as ApiErrorCode)
}

/** A server code we do not recognise. Report it; never guess at its meaning. */
export function unknownCode(value: string): ApiError {
  return new ApiError({
    code: 'UNKNOWN',
    message: `Unexpected server response (${value}).`,
  })
}