/**
 * A runner's run.
 *
 * There is no GET /runs/{id}. The run is read from /runs/mine, so this screen
 * never pretends to have a detail endpoint the contract does not define.
 *
 * Order matters: holds for this run come first, then pending candidates in the
 * server's order. A candidate preview comes from the list — this screen never
 * fetches participant-only detail for a stranger.
 *
 * Add sends the status actually displayed. An existing valid hold for this run
 * converts even when available is zero. Skip dismisses for this run only.
 */

import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/errors'
import type { Quest, Run } from '../api/types'
import { QuestCard } from '../components/QuestCard'
import { Banner, Button, ConfirmSheet, EmptyState, Spinner } from '../components/ui'
import { formatCountdown, secondsUntil } from '../state/serverClock'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { usePolling } from '../state/usePolling'
import type { Nav } from '../state/useNav'

type Pending = { kind: 'lock' } | { kind: 'abort' } | null

export function RunDetail({ nav, runId }: { nav: Nav; runId: string }) {
  const { api } = useSession()
  const { byId, refresh: refreshLocations } = useLocations()
  const now = useNow()

  const [run, setRun] = useState<Run | null>(null)
  const [candidates, setCandidates] = useState<Quest[]>([])
  const [assigned, setAssigned] = useState<Quest[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)

  const load = useCallback(async () => {
    const [runs, links] = await Promise.all([api.myRuns(), api.myQuests('runner')])
    const found = runs.find((item) => item.id === runId) ?? null
    setRun(found)
    if (!found) {
      // Not the caller's run, or it is gone. Clear what was on screen.
      setCandidates([])
      setAssigned([])
      setError('This run is no longer available to you.')
      setLoading(false)
      return
    }
    try {
      const list = await api.candidates(runId)
      setCandidates(list)
    } catch {
      setCandidates([])
    }
    setAssigned(links.filter((quest) => quest.runId === runId))
    setError(null)
    setLoading(false)
  }, [api, runId])

  const polling = usePolling(load, { intervalMs: 5000 })

  useEffect(() => {
    if (polling.hasError) setError('Could not refresh this run.')
  }, [polling.hasError])

  const afterMutation = useCallback(() => {
    void load()
    refreshLocations()
  }, [load, refreshLocations])

  const add = async (quest: Quest) => {
    setBusyId(quest.id)
    setNotice(null)
    try {
      await api.accept(quest.id, {
        runId,
        // Exactly what the card displayed. Never a guess at what it should be.
        expectedStatus: quest.status === 'HELD' ? 'HELD' : 'PENDING',
      })
      setNotice(`Added ${quest.requester.alias}'s parcel.`)
      afterMutation()
    } catch (cause) {
      setNotice(
        cause instanceof ApiError
          ? `${cause.message} Refreshed the list.`
          : 'Could not add that parcel. Nothing changed.',
      )
      afterMutation()
    } finally {
      setBusyId(null)
    }
  }

  const skip = async (quest: Quest) => {
    setBusyId(quest.id)
    setNotice(null)
    try {
      await api.skip(quest.id, { runId })
      afterMutation()
    } catch (cause) {
      setNotice(cause instanceof ApiError ? cause.message : 'Could not skip that parcel.')
      afterMutation()
    } finally {
      setBusyId(null)
    }
  }

  const confirmAction = async () => {
    if (!pending) return
    setConfirmBusy(true)
    try {
      const updated =
        pending.kind === 'lock' ? await api.lockRun(runId) : await api.abortRun(runId)
      setRun(updated)
      setNotice(
        pending.kind === 'lock'
          ? 'Intake closed. Held slots were released.'
          : 'Run ended. Parcels you already collected stay linked to you.',
      )
      setPending(null)
      afterMutation()
    } catch (cause) {
      setNotice(cause instanceof ApiError ? cause.message : 'That action did not apply.')
      setPending(null)
      afterMutation()
    } finally {
      setConfirmBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="app">
        <Spinner label="Loading run" />
      </div>
    )
  }

  if (!run) {
    return (
      <div className="app">
        <header className="app__header">
          <Button variant="ghost" onClick={nav.back}>
            ← Back
          </Button>
        </header>
        <Banner tone="error" title="Run unavailable">
          {error}
        </Banner>
      </div>
    )
  }

  const locationName = byId.get(run.locationId)?.name ?? 'Pickup location'
  const openIntake = run.status === 'OPEN' || run.status === 'LOCKED'
  const holdCountdown = secondsUntil(run.expiresAt, now)

  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>
          ← Back
        </Button>
        {/* A run's status is not a quest's status. Never borrow a quest badge for it. */}
        <span className="badge">{run.status}</span>
      </header>

      <h1>Your run</h1>

      <section className="card card--active">
        <div className="card__title">
          <h3>{locationName}</h3>
          <span className="badge">
            {run.available}/{run.capacity} free
          </span>
        </div>
        <hr className="rule" />
        <p className="muted">
          Status {run.status}. {holdCountdown > 0
            ? `Closes in ${formatCountdown(holdCountdown)}.`
            : 'Closing window has passed.'}
        </p>
        {openIntake ? (
          <div className="grid-2">
            <Button onClick={() => setPending({ kind: 'lock' })}>Lock intake</Button>
            <Button variant="danger" onClick={() => setPending({ kind: 'abort' })}>
              Abort run
            </Button>
          </div>
        ) : null}
      </section>

      {notice ? (
        <Banner tone="info" title="Run updated">
          {notice}
        </Banner>
      ) : null}

      {error && run ? (
        <Banner tone="error" title="Refresh problem">
          {error}{' '}
          <Button variant="ghost" onClick={polling.refresh}>
            Retry
          </Button>
        </Banner>
      ) : null}

      <section className="stack">
        <h2>Candidates</h2>
        <p className="faint">
          Your held slots first, then open requests. Previews only — you see the size and
          who asked, never their parcel label or contact details.
        </p>
        {candidates.length === 0 ? (
          <EmptyState title="No parcels are waiting on this route right now." />
        ) : (
          candidates.map((quest) => (
            <QuestCard
              key={quest.id}
              quest={quest}
              locationName={locationName}
              now={now}
              perspective="runner"
              actions={
                <>
                  <Button
                    variant="primary"
                    busy={busyId === quest.id}
                    disabled={quest.onHold}
                    onClick={() => void add(quest)}
                  >
                    Add
                  </Button>
                  <Button
                    busy={busyId === quest.id}
                    disabled={quest.onHold}
                    onClick={() => void skip(quest)}
                  >
                    Skip
                  </Button>
                </>
              }
            />
          ))
        )}
      </section>

      <hr className="rule" />

      <section className="stack">
        <h2>Parcels on this run</h2>
        {assigned.length === 0 ? (
          <p className="muted">Nothing assigned yet.</p>
        ) : (
          assigned.map((quest) => (
            <QuestCard
              key={quest.id}
              quest={quest}
              locationName={locationName}
              now={now}
              perspective="runner"
              onOpen={() => nav.go({ name: 'quest', questId: quest.id })}
            />
          ))
        )}
      </section>

      <ConfirmSheet
        open={pending?.kind === 'lock'}
        title="Lock this run"
        consequence="Nobody new can be added. Slots people are holding are released. Parcels you already accepted stay yours until their own deadline."
        confirmLabel="Lock intake"
        cancelLabel="Leave it open"
        busy={confirmBusy}
        onConfirm={() => void confirmAction()}
        onCancel={() => setPending(null)}
      />

      <ConfirmSheet
        open={pending?.kind === 'abort'}
        title="Abort this run"
        consequence="This ends the run for good. Parcels nobody has collected go back to the open pool or expire. Parcels you already collected stay with you and you must still hand them over."
        confirmLabel="Abort run"
        cancelLabel="Keep the run"
        busy={confirmBusy}
        onConfirm={() => void confirmAction()}
        onCancel={() => setPending(null)}
      />
    </div>
  )
}