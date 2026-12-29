import { useCallback, useEffect, useRef, useState } from 'react'

const MAX_BACKOFF_MS = 30_000

export interface PollingOptions {
  intervalMs: number
  enabled?: boolean
  /** Refetch immediately when the screen's resource changes. */
  resource?: string
}

export interface PollingState {
  isOnline: boolean
  isPaused: boolean
  /** Set after an error; clears on the next success. Drives the stale banner. */
  hasError: boolean
  /** Force an immediate fetch. Call after any mutation. */
  refresh: () => Promise<void>
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

export function usePolling(task: () => Promise<unknown>, options: PollingOptions): PollingState {
  const isOnline = useOnline()
  const [hasError, setHasError] = useState(false)
  const [isPaused, setPaused] = useState(() => document.hidden)
  const taskRef = useRef(task)
  taskRef.current = task
  const active = options.enabled !== false && isOnline && !isPaused
  const pending = useRef<Promise<void> | null>(null)
  const queued = useRef(false)
  const enabled = useRef(false)
  const failures = useRef(0)

  // A mutation during a read needs one follow-up fetch after that read settles.
  const refresh = useCallback(() => {
    if (!enabled.current || document.hidden || !navigator.onLine) return Promise.resolve()
    if (pending.current) {
      queued.current = true
      return pending.current
    }
    const run = async () => {
      do {
        queued.current = false
        try {
          await taskRef.current()
          failures.current = 0
          setHasError(false)
        } catch {
          failures.current++
          setHasError(true)
        }
      } while (queued.current && enabled.current && !document.hidden && navigator.onLine)
    }
    pending.current = run().finally(() => { pending.current = null })
    return pending.current
  }, [])

  useEffect(() => {
    const visibility = () => setPaused(document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [])

  useEffect(() => {
    if (!active) return
    enabled.current = true
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      if (cancelled) return
      await refresh()
      if (!cancelled) {
        timer = setTimeout(tick, Math.min(MAX_BACKOFF_MS, options.intervalMs * 2 ** failures.current))
      }
    }
    // Defer one microtask so StrictMode's setup/cleanup pair performs a single read.
    void Promise.resolve().then(tick)
    const focus = () => { if (!pending.current) void refresh() }
    window.addEventListener('focus', focus)
    return () => {
      enabled.current = false
      cancelled = true
      queued.current = false
      clearTimeout(timer)
      window.removeEventListener('focus', focus)
    }
  }, [active, refresh, options.intervalMs, options.resource])

  return { isOnline, isPaused, hasError, refresh }
}
