import { useState } from 'react'
import { ApiError } from '../api/errors'
import { serverNow } from './serverClock'
import { useNow } from './useNow'

export function useRetry() {
  const now = useNow()
  const [until, setUntil] = useState(0)
  return {
    seconds: Math.max(0, Math.ceil((until - now) / 1000)),
    record(error: unknown) {
      if (error instanceof ApiError && error.retryAfterSeconds) {
        setUntil(serverNow() + error.retryAfterSeconds * 1000)
      }
    },
  }
}
