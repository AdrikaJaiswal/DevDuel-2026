import { describe, expect, it } from 'vitest'
import { quest, RUN } from '../test/mockApi'
import { eligibleCandidate } from './RunDetail'

describe('candidate actions', () => {
  const now = Date.parse(RUN.expiresAt) - 60_000
  const full = { ...RUN, available: 0 }
  const held = quest({ status: 'HELD', runId: RUN.id, holdUntil: RUN.expiresAt })

  it('permits an own hold at zero availability without admitting new work', () => {
    expect(eligibleCandidate(held, full, now, true)).toBe(true)
    expect(eligibleCandidate(quest(), full, now, true)).toBe(false)
    expect(eligibleCandidate(quest(), RUN, now, true)).toBe(true)
    expect(eligibleCandidate({ ...held, runId: 'another' }, RUN, now, true)).toBe(false)
  })

  it('blocks expired, disputed, assigned and closed candidates', () => {
    for (const accepting of [true, false]) {
      expect(eligibleCandidate({ ...held, holdUntil: new Date(now).toISOString() }, RUN, now, accepting)).toBe(false)
      expect(eligibleCandidate({ ...held, onHold: true }, RUN, now, accepting)).toBe(false)
      expect(eligibleCandidate(quest({ status: 'ACCEPTED' }), RUN, now, accepting)).toBe(false)
      expect(eligibleCandidate(held, { ...RUN, status: 'LOCKED' }, now, accepting)).toBe(false)
    }
  })
})
