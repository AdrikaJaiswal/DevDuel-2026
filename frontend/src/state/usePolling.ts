/**
 * Polling.
 *
 * Contract: visible activity every 5s, open chat every 2s, immediately on focus
 * or reconnect and after a mutation. No overlapping requests. Ignore stale
 * responses. Back off up to 30s on errors and respect longer server cooldowns.
 *
 * Pausing while the tab is hidden is not optional: a background tab polling a
 * session API is how a demo session gets throttled or expired by its own UI.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

const MAX_BACKOFF_MS = 30_000

export interface PollingOptions {
  intervalMs: number
  enabled?: boolean
  /** Longest back the server asked for, in seconds. Overrides local backoff. */
  retryAfterSeconds?: number | null
}

export interface PollingState {
  isOnline: boolean
  isPaused: boolean
  /** Set after an error; clears on the next success. Drives the stale banner. */
  hasError: boolean
  /** Force an immediate fetch. Call after any mutation. */
  refresh: () => void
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
  const [isPaused, setPaused] = useState(false)

  const taskRef = useRef(task)
  taskRef.current = task

  const enabled = options.enabled !== false
  const running = enabled && isOnline && !isPaused

  const inFlight = useRef(false)
  const generation = useRef(0)
  const failures = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const run = useCallback(async () => {
    if (inFlight.current) return // no overlapping requests
    inFlight.current = true
    const ticket = ++generation.current
    try {
      await taskRef.current()
      if (ticket === generation.current) {
        failures.current = 0
        setHasError(false)
      }
    } catch {
      if (ticket === generation.current) {
        failures.current += 1
        setHasError(true)
      }
    } finally {
      inFlight.current = false
    }
  }, [])

  const refresh = useCallback(() => {
    void run()
  }, [run])

  // Immediate fetch on enable, and on focus or reconnect.
  useEffect(() => {
    if (!running) return
    void run()

    const onVisible = () => {
      if (document.visibilityState === 'visible') void run()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [running, run])

  // Interval with error backoff.
  useEffect(() => {
    if (!running) return
    let cancelled = false

    const schedule = () => {
      if (cancelled) return
      const backoffFactor = Math.min(2 ** failures.current, MAX_BACKOFF_MS / options.intervalMs)
      const serverFloor =
        options.retryAfterSeconds && options.retryAfterSeconds * 1000 > options.intervalMs
          ? options.retryAfterSeconds * 1000
          : 0
      const delay = Math.min(
        MAX_BACKOFF_MS,
        Math.max(options.intervalMs * Math.max(1, backoffFactor), serverFloor),
      )
      timer.current = setTimeout(async () => {
        await run()
        schedule()
      }, delay)
    }

    schedule()
    return () => {
      cancelled = true
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
    }
  }, [running, run, options.intervalMs, options.retryAfterSeconds, hasError])

  // Hidden tabs pause; returning to visible resumes through the effect above.
  useEffect(() => {
    const onVisible = () => setPaused(document.visibilityState === 'hidden')
    onVisible()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  return { isOnline, isPaused, hasError, refresh }
}