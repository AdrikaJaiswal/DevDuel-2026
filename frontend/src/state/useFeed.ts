import { useCallback, useRef, useState } from 'react'
import { ApiError } from '../api/errors'
import { mergeNewest } from '../api/pages'
import type { Page } from '../api/types'
import { usePolling } from './usePolling'

// The cursor belongs to the oldest loaded page. A live refresh must not rewind
// it, except when a long disconnection leaves a gap before the newest page.
export function useFeed<T extends { id: string; createdAt: string }>(
  read: (before?: string) => Promise<Page<T>>,
  intervalMs: number,
  onClosed?: () => void,
) {
  const [items, setItems] = useState<T[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [closed, setClosed] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [olderError, setOlderError] = useState(false)
  const newest = useRef<string | undefined>(undefined)
  const fetching = useRef(false)

  const merge = useCallback((incoming: T[]) => {
    setItems((current) => mergeNewest(current, incoming))
  }, [])

  const load = async (before?: string) => {
    if (fetching.current) return
    fetching.current = true
    try {
      const page = await read(before)
      if (before || !newest.current || !page.items.some((item) => item.id === newest.current)) {
        setNext(page.next)
      }
      if (!before) newest.current = page.items[0]?.id
      merge(page.items)
      setReady(true)
    } catch (cause) {
      if (onClosed && cause instanceof ApiError && [403, 404, 409, 410].includes(cause.status ?? 0)) {
        setClosed(true)
        setItems([])
        onClosed()
      }
      throw cause
    } finally {
      fetching.current = false
    }
  }
  const polling = usePolling(() => load(), { intervalMs, enabled: !closed })

  const loadOlder = async () => {
    if (!next || fetching.current || !polling.isOnline) return
    setLoadingOlder(true)
    setOlderError(false)
    try {
      await load(next)
    } catch {
      setOlderError(true)
    } finally {
      setLoadingOlder(false)
    }
  }

  return { items, merge, next, ready, closed, polling, loadingOlder, loadOlder, olderError }
}
