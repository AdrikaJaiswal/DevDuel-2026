/**
 * Page<T> handling.
 *
 * The contract returns the newest 30 in descending (createdAt, id) order, with
 * `next` as an opaque older-page cursor. Chat has to be shown oldest-first, so
 * the reversal lives here rather than inside a component that might get it
 * subtly wrong.
 *
 * Every merge dedupes by id. A message can legitimately appear in two pages
 * while it sits near the boundary of both, and rendering it twice would look
 * like the other person said it twice.
 */

import type { Message, Notice } from './types'

interface Stamped {
  id: string
  createdAt: string
}

/** Descending (createdAt, id), which is the order the contract guarantees. */
function compareDescending(a: Stamped, b: Stamped): number {
  const time = (value: string) => value.replace(/Z$/, value.includes('.') ? '' : '.').padEnd(26, '0')
  const left = time(a.createdAt)
  const right = time(b.createdAt)
  if (left === right) {
    if (a.id === b.id) return 0
    return a.id > b.id ? -1 : 1
  }
  return left > right ? -1 : 1
}

export function sortNewest<T extends Stamped>(items: readonly T[]): T[] {
  return items.slice().sort(compareDescending)
}

/** Oldest first. Reversing a sorted-descending list keeps the id tie-break. */
export function sortOldest<T extends Stamped>(items: readonly T[]): T[] {
  return sortNewest(items).reverse()
}

/**
 * Union of two lists, newest first, no duplicate ids. Later entries win, so a
 * refreshed page corrects an older copy of the same message.
 */
export function mergeNewest<T extends Stamped>(
  current: readonly T[],
  incoming: readonly T[],
): T[] {
  const byId = new Map<string, T>()
  for (const item of sortNewest([...current, ...incoming])) byId.set(item.id, item)
  return [...byId.values()]
}

export type { Message, Notice }