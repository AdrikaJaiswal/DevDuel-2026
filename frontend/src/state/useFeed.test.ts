import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { sortOldest } from '../api/pages'
import { ApiError } from '../api/errors'
import { useFeed } from './useFeed'

const a = { id: 'a', createdAt: '2026-12-29T12:00:00Z' }
const b = { id: 'b', createdAt: '2026-12-29T12:00:00.000001Z' }
const c = { ...b, id: 'c' }
const d = { ...b, id: 'd' }

describe('live pages', () => {
  it('keeps the older cursor after live refresh, deduplicating the boundary with subsecond ordering', async () => {
    const read = vi.fn(async (before?: string) => {
      if (before === 'first') return { items: [c, b], next: 'second' }
      if (before === 'second') return { items: [a], next: null }
      return { items: [d, c], next: 'first' }
    })
    const { result } = renderHook(() => useFeed(read, 5000))
    await waitFor(() => expect(result.current.next).toBe('first'))
    await act(() => result.current.loadOlder())
    await act(() => result.current.polling.refresh())
    expect(result.current.next).toBe('second')
    await act(() => result.current.loadOlder())
    await act(() => result.current.polling.refresh())
    expect(result.current.next).toBeNull()
    expect(sortOldest(result.current.items)).toEqual([a, b, c, d])
  })

  it('removes a closed conversation immediately on loss of access', async () => {
    const read = vi.fn(async () => ({ items: [a], next: null }))
    const closed = vi.fn()
    const { result } = renderHook(() => useFeed(read, 2000, closed))
    await waitFor(() => expect(result.current.items).toEqual([a]))
    read.mockRejectedValueOnce(new ApiError({ code: 'NOT_FOUND', message: 'Unavailable', status: 404 }))
    await act(() => result.current.polling.refresh())
    expect(result.current.items).toEqual([])
    expect(closed).toHaveBeenCalledOnce()
  })
})
