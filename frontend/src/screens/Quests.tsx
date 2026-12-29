/**
 * Quest lists.
 *
 * Three tabs, and the mapping is exact:
 *   pending  PENDING and HELD, with the reservation countdown visible
 *   active   ACCEPTED and COLLECTED
 *   history  COMPLETED, CANCELLED and EXPIRED, each with its own badge
 *
 * Cancellation and an uncollected return are never presented as delivery. The
 * history tab says what actually happened.
 */

import roleLogo from '../assets/pingr.svg'
import { useCallback, useState } from 'react'
import { ApiError } from '../api/errors'
import type { Quest, QuestStatus } from '../api/types'
import { QuestCard } from '../components/QuestCard'
import { Banner, Button, ConfirmSheet, EmptyState, Spinner } from '../components/ui'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { usePolling } from '../state/usePolling'
import type { Nav, QuestTab } from '../state/useNav'

const TABS: { id: QuestTab; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'active', label: 'Active' },
  { id: 'history', label: 'History' },
]

const STATUSES: Record<QuestTab, QuestStatus[]> = {
  pending: ['PENDING', 'HELD'],
  active: ['ACCEPTED', 'COLLECTED'],
  history: ['COMPLETED', 'CANCELLED', 'EXPIRED'],
}

export function Quests({ nav, tab }: { nav: Nav; tab: QuestTab }) {
  const { api, user } = useSession()
  const { byId, refresh: refreshLocations } = useLocations()
  const now = useNow()

  const [quests, setQuests] = useState<Quest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [cancelTarget, setCancelTarget] = useState<Quest | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [asRequester, asRunner] = await Promise.all([
      api.myQuests('requester'),
      api.myQuests('runner'),
    ])
    // Dedupe by id: the same quest can appear in both lists.
    const merged = new Map<string, Quest>()
    for (const quest of [...asRequester, ...asRunner]) merged.set(quest.id, quest)
    setQuests([...merged.values()])
    setCancelTarget((target) => {
      if (!target) return null
      const current = merged.get(target.id)
      return current && current.status === target.status && !current.onHold ? current : null
    })
    setError(null)
    setLoading(false)
  }, [api])

  const polling = usePolling(load, { intervalMs: 5000 })

  const visible = quests.filter((quest) => STATUSES[tab].includes(quest.status))
  const asRequester = visible.filter((quest) => quest.requester.id === user?.id)
  const asRunner = visible.filter((quest) => quest.runner?.id === user?.id)

  const cancel = async () => {
    if (!cancelTarget) return
    setBusy(true)
    try {
      await api.cancel(cancelTarget.id)
      setNotice('Cancelled. The runner assignment is closed.')
      setCancelTarget(null)
      await polling.refresh()
      refreshLocations()
    } catch (cause) {
      setNotice(cause instanceof ApiError ? cause.message : 'That cancellation did not apply.')
      setCancelTarget(null)
      await polling.refresh()
    } finally {
      setBusy(false)
    }
  }

  const renderCard = (quest: Quest, perspective: 'requester' | 'runner') => (
    <QuestCard
      key={quest.id}
      quest={quest}
      locationName={byId.get(quest.locationId)?.name ?? 'Pickup location'}
      now={now}
      perspective={perspective}
      actions={
        <>
          <Button variant="ghost" onClick={() =>
            quest.status === 'HELD' && perspective === 'runner' && quest.runId
              ? nav.go({ name: 'run', runId: quest.runId })
              : nav.go({ name: 'quest', questId: quest.id })
          }>
            {quest.status === 'HELD' && perspective === 'runner' ? 'Open run' : 'Open details'}
          </Button>
          {perspective === 'requester' &&
          ['PENDING', 'HELD', 'ACCEPTED'].includes(quest.status) &&
          !quest.onHold ? (
            <Button variant="danger" disabled={!polling.isOnline || polling.hasError || busy} onClick={() => setCancelTarget(quest)}>
              Cancel request
            </Button>
          ) : null}
        </>
      }
    />
  )

  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>
          ← Back
        </Button>
      </header>

      <img src={roleLogo} alt="PINGR" className="role-logo" />
      <h1>Your parcels</h1>

      <div className="row" role="tablist" aria-label="Parcel lists">
        {TABS.map((item) => (
          <Button
            key={item.id}
            role="tab"
            aria-selected={item.id === tab}
            variant={item.id === tab ? 'primary' : 'default'}
            onClick={() => nav.go({ name: 'quests', tab: item.id })}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {loading && !polling.hasError ? <Spinner label="Loading parcels" /> : null}

      {error || polling.hasError ? (
        <Banner tone="error" title="Could not refresh">
          {error ?? 'Your lists are out of date.'}{' '}
          <Button variant="ghost" onClick={polling.refresh}>
            Retry
          </Button>
        </Banner>
      ) : null}

      {notice ? (
        <Banner tone="info" title="Cancellation">
          {notice}
        </Banner>
      ) : null}

      {tab === 'pending' ? (
        <section className="stack">
          <h2>You asked for</h2>
          {asRequester.length === 0 ? (
            <EmptyState title="No open requests.">
              <Button onClick={() => nav.go({ name: 'ask' })}>Request pickup</Button>
            </EmptyState>
          ) : (
            asRequester.map((quest) => renderCard(quest, 'requester'))
          )}

          <hr className="rule" />

          <h2>Reserved for your runs</h2>
          {asRunner.length === 0 ? (
            <EmptyState title="Nothing is held or waiting on your runs.">
              <Button variant="ghost" onClick={() => nav.go({ name: 'runs' })}>
                Open your runs
              </Button>
            </EmptyState>
          ) : (
            asRunner.map((quest) => renderCard(quest, 'runner'))
          )}
        </section>
      ) : null}

      {tab === 'active' ? (
        <section className="stack">
          {visible.length === 0 ? (
            <EmptyState title="Nothing in progress. Collected parcels stay visible here even if the run ends." />
          ) : (
            visible.map((quest) =>
              renderCard(quest, quest.requester.id === user?.id ? 'requester' : 'runner'),
            )
          )}
        </section>
      ) : null}

      {tab === 'history' ? (
        <section className="stack">
          {visible.length === 0 ? <EmptyState title="No finished parcels yet." /> : null}
          {visible.map((quest) => (
            <div key={quest.id}>
              {renderCard(quest, quest.requester.id === user?.id ? 'requester' : 'runner')}
              {quest.status === 'CANCELLED' || quest.status === 'EXPIRED' ? (
                <p className="faint">
                  This parcel was never handed over. It is not a delivery.
                </p>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      <ConfirmSheet
        open={Boolean(cancelTarget)}
        title="Cancel this request"
        consequence="The runner you assigned is released and their slot comes back. If the parcel has already been collected you cannot cancel — you would have to report the problem instead."
        confirmLabel="Cancel request"
        busy={busy}
        disabled={!polling.isOnline || polling.hasError}
        onConfirm={() => void cancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  )
}