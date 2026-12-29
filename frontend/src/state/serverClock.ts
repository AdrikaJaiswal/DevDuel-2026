/**
 * Server clock.
 *
 * Every countdown is drawn against this, never Date.now(). A laptop with a fast
 * or slow clock must not make a hold look live when the server has expired it.
 *
 * The offset is derived from the serverTime the API returns on every response.
 * It lags by roughly one round trip, which errs toward showing slightly less
 * time remaining. That is the safe direction: the UI never transitions state at
 * zero, it refetches.
 */

let offsetMs = 0
let hasSample = false

export function syncServerClock(serverTime: string): void {
  const epoch = Date.parse(serverTime)
  if (Number.isNaN(epoch)) return
  offsetMs = epoch - Date.now()
  hasSample = true
}

/** True once at least one response has supplied a serverTime. */
export function hasClockSample(): boolean {
  return hasSample
}

export function serverNow(): number {
  return Date.now() + offsetMs
}

/** Whole seconds remaining, floored at zero. Zero means "refetch", not "done". */
export function secondsUntil(timestamp: string, from: number = serverNow()): number {
  const epoch = Date.parse(timestamp)
  if (Number.isNaN(epoch)) return 0
  return Math.max(0, Math.round((epoch - from) / 1000))
}

/**
 * Short age of a timestamp, drawn against the server clock rather than the
 * device clock, so a fast laptop does not make a message look brand new.
 */
export function formatAgo(timestamp: string, from: number = serverNow()): string {
  const epoch = Date.parse(timestamp)
  if (Number.isNaN(epoch)) return ''
  const seconds = Math.round((from - epoch) / 1000)
  if (seconds < 0) return 'just now'
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(s / 60)
  const rest = s % 60
  return `${m}:${String(rest).padStart(2, '0')}`
}

export function resetServerClock(): void {
  offsetMs = 0
  hasSample = false
}