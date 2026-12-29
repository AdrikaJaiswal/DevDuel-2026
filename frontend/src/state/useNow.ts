import { useEffect, useState } from 'react'
import { serverNow } from './serverClock'

/**
 * A ticking clock for display only.
 *
 * Hitting zero here must never change state: the caller refetches. That is why
 * this returns a number and nothing else.
 */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => serverNow())

  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), intervalMs)
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(serverNow())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [intervalMs])

  return now
}