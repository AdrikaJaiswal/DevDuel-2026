/**
 * My runs.
 *
 * Current and recent runs, kept separate from eligible requests. A run that is
 * LOCKED, ABORTED, EXPIRED or CLOSED takes no more intake, but a LOCKED run may
 * still allow a pickup before its deadline, and collected work stays reachable
 * whatever the run's status is.
 */

import roleLogo from '../assets/pickr.svg'
import { useCallback, useState } from 'react'
import type { Run } from '../api/types'
import { Button, EmptyState, Spinner } from '../components/ui'
import { formatCountdown, secondsUntil } from '../state/serverClock'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { usePolling } from '../state/usePolling'
import type { Nav } from '../state/useNav'

function isCurrent(run: Run): boolean {
  return run.status === 'OPEN' || run.status === 'LOCKED'
}

export function Runs({ nav }: { nav: Nav }) {
  const { api } = useSession()
  const { byId } = useLocations()
  const now = useNow()
  const [runs, setRuns] = useState<Run[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const next = await api.myRuns()
    setRuns(next)
    setError(null)
    setLoading(false)
  }, [api])

  const polling = usePolling(load, { intervalMs: 5000 })

  const current = runs.filter(isCurrent)
  const recent = runs.filter((run) => !isCurrent(run))

  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>
          ← Back
        </Button>
      </header>

      <img src={roleLogo} alt="PICKR" className="role-logo" />
      <h1>Your runs</h1>

      {loading && !polling.hasError ? <Spinner label="Loading runs" /> : null}

      {error || polling.hasError ? (
        <p className="banner banner--error" role="alert">
          Could not load your runs.{' '}
          <Button variant="ghost" onClick={polling.refresh}>
            Retry
          </Button>
        </p>
      ) : null}

      <section className="stack">
        <h2>Current</h2>
        {current.length === 0 ? (
          <EmptyState title="No run is open right now." />
        ) : (
          current.map((run) => (
            <div className="card card--active" key={run.id}>
              <div className="card__title">
                <h3>{byId.get(run.locationId)?.name ?? 'Pickup location'}</h3>
                <span className="badge">{run.status}</span>
              </div>
              <hr className="rule" />
              <p className="muted">
                {run.available} of {run.capacity} free •{' '}
                {secondsUntil(run.expiresAt, now) > 0
                  ? `closes in ${formatCountdown(secondsUntil(run.expiresAt, now))}`
                  : 'window passed'}
              </p>
              <Button variant="primary" onClick={() => nav.go({ name: 'run', runId: run.id })}>
                Open run
              </Button>
            </div>
          ))
        )}
      </section>

      <hr className="rule" />

      <section className="stack">
        <h2>Recent</h2>
        {recent.length === 0 ? (
          <p className="muted">Nothing older than this.</p>
        ) : (
          recent.map((run) => (
            <div className="card" key={run.id}>
              <div className="card__title">
                <h3>{byId.get(run.locationId)?.name ?? 'Pickup location'}</h3>
                <span className="badge">{run.status}</span>
              </div>
              <p className="faint">
                Ended with {run.available} of {run.capacity} slots unused. Collected parcels
                remain active until handover.
              </p>
              <Button variant="ghost" onClick={() => nav.go({ name: 'run', runId: run.id })}>
                Open run
              </Button>
            </div>
          ))
        )}
      </section>

      <Button variant="primary" block onClick={() => nav.go({ name: 'newRun' })}>
        Open a new run
      </Button>
    </div>
  )
}