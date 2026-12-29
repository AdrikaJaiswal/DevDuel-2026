/**
 * Quest card.
 *
 * Replaces the prototype's clipped one-line phone rows. Every card states
 * location, size, the permitted alias, the exact status and the countdown that
 * actually applies to whoever is looking.
 *
 * Two rules the contract is strict about:
 *   - parcelRef is never rendered here. List responses do not carry it, and a
 *     stale value must never resurface from cached state.
 *   - onHold overrides everything. The card says "Under review" and offers
 *     nothing that could conflict.
 */

import type { ReactNode } from 'react'
import type { Quest } from '../api/types'
import { secondsUntil } from '../state/serverClock'
import { Countdown, StatusBadge } from './ui'

export interface QuestCardProps {
  quest: Quest
  locationName: string
  now: number
  /** Whose list this is. Changes which alias is "theirs" and which deadline matters. */
  perspective: 'requester' | 'runner' | 'any'
  actions?: ReactNode
  onOpen?: () => void
}

/**
 * HELD shows a reservation countdown, which is not a dispute and not an
 * acceptance. ACCEPTED ignores expiresAt: that deadline is for finding a
 * runner, not for ending work already accepted.
 */
function deadlineFor(quest: Quest): { label: string; timestamp: string } | null {
  if (quest.status === 'HELD' && quest.holdUntil) {
    return { label: 'Hold ends in', timestamp: quest.holdUntil }
  }
  if (quest.status === 'PENDING') {
    return { label: 'Find a runner in', timestamp: quest.expiresAt }
  }
  return null
}

export function QuestCard({
  quest,
  locationName,
  now,
  perspective,
  actions,
  onOpen,
}: QuestCardProps) {
  const deadline = deadlineFor(quest)
  const expired = deadline ? secondsUntil(deadline.timestamp, now) === 0 : false

  return (
    <article className={`card${quest.status === 'ACCEPTED' || quest.status === 'COLLECTED' ? ' card--active' : ''}`}>
      <div className="card__title">
        <h3>{locationName}</h3>
        <StatusBadge status={quest.status} />
      </div>

      <hr className="rule" />

      <div className="row">
        <span className="badge">{quest.size}</span>
        <span className="muted">
          {perspective === 'runner'
            ? `Requested by ${quest.requester.alias}`
            : quest.runner
              ? `Runner ${quest.runner.alias}`
              : 'No runner yet'}
        </span>
      </div>

      {quest.onHold ? (
        // Overrides ordinary actions regardless of status. Never infer a
        // resolution, and never show staff controls.
        <p className="muted">Under review. Actions are paused until it is resolved.</p>
      ) : (
        <>
          {deadline ? (
            <p>
              {expired ? (
                <span className="muted">Deadline passed. Refreshing…</span>
              ) : (
                <Countdown timestamp={deadline.timestamp} label={deadline.label} now={now} />
              )}
            </p>
          ) : null}
          {quest.status === 'HELD' && <p className="muted">Reserved temporarily. The runner still needs to accept.</p>}
        </>
      )}

      {actions ? <div className="stack stack--tight">{actions}</div> : null}
      {onOpen ? (
        <button type="button" className="button button--ghost" onClick={onOpen}>
          Open details
        </button>
      ) : null}
    </article>
  )
}