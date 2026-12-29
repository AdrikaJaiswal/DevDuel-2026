/**
 * Action hub.
 *
 * Two labelled actions, action first and nickname second:
 *   "Collect for others"  — the runner journey (PICKR)
 *   "Request pickup"      — the requester journey (PINGR)
 * The prototype switched these labels between frames. One account can do either,
 * and picking a view never changes authentication or sends a role.
 *
 * Locations are shown with their real open counts, including zero. Nothing here
 * invents demand.
 */

import { useCallback, useState } from 'react'
import type { Quest } from '../api/types'
import { Button, EmptyState, Spinner } from '../components/ui'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { usePolling } from '../state/usePolling'
import type { Nav } from '../state/useNav'

function isActive(quest: Quest): boolean {
  return quest.status === 'ACCEPTED' || quest.status === 'COLLECTED'
}

export function Home({ nav }: { nav: Nav }) {
  const { user, api, logout, logoutFailed } = useSession()
  const { locations, loading, error, isOnline, refresh } = useLocations()
  const now = useNow()
  const [activeCount, setActiveCount] = useState(0)
  const [activeError, setActiveError] = useState(false)

  const loadActive = useCallback(async () => {
    const [asRequester, asRunner] = await Promise.all([
      api.myQuests('requester'),
      api.myQuests('runner'),
    ])
    const seen = new Map<string, Quest>()
    for (const quest of [...asRequester, ...asRunner]) seen.set(quest.id, quest)
    setActiveCount([...seen.values()].filter(isActive).length)
    setActiveError(false)
  }, [api])

  const polling = usePolling(loadActive, { intervalMs: 5000, enabled: Boolean(user) })

  return (
    <div className="app">
      <header className="app__header">
        <div className="row">
          <span className="avatar" aria-hidden="true">
            {user?.alias.slice(0, 2).toUpperCase() ?? '??'}
          </span>
          <div className="stack stack--tight">
            <span className="alias">{user?.alias}</span>
            <span className="faint">Signed in</span>
          </div>
        </div>
        <Button variant="ghost" onClick={() => void logout()}>
          Log out
        </Button>
      </header>

      {logoutFailed ? (
        <p className="banner banner--error" role="alert">
          Log out did not reach PINGO. Your session may still be open.{' '}
          <Button variant="ghost" onClick={() => void logout()}>
            Try again
          </Button>
        </p>
      ) : null}

      {!isOnline ? (
        <p className="banner banner--warn" role="status">
          You are offline. Showing the last state PINGO sent. Nothing can be changed until
          the connection returns.
        </p>
      ) : null}

      <section className="stack">
        <h2>Collect for others</h2>
        <p className="muted">
          You are the runner. Open a slot on your route, then add parcels that fit.
        </p>
        <Button variant="primary" block onClick={() => nav.go({ name: 'newRun' })}>
          Collect for others
        </Button>
      </section>

      <hr className="rule" />

      <section className="stack">
        <h2>Request pickup</h2>
        <p className="muted">
          You are the requester. Someone already going there collects your prepaid parcel.
        </p>
        <Button block onClick={() => nav.go({ name: 'ask' })}>
          Request pickup
        </Button>
      </section>

      <hr className="rule" />

      <section className="stack">
        <h2>Your work</h2>
        {activeError || polling.hasError ? (
          <p className="banner banner--error" role="alert">
            Could not load your work.{' '}
            <Button variant="ghost" onClick={polling.refresh}>
              Retry
            </Button>
          </p>
        ) : activeCount > 0 ? (
          <Button block onClick={() => nav.go({ name: 'quests', tab: 'active' })}>
            {activeCount} parcel{activeCount === 1 ? '' : 's'} in progress
          </Button>
        ) : (
          <p className="muted">Nothing in progress right now.</p>
        )}
        <Button variant="ghost" block onClick={() => nav.go({ name: 'quests', tab: 'pending' })}>
          Pending, active and history
        </Button>
      </section>

      <hr className="rule" />

      <section className="stack">
        <h2>Pickup locations</h2>
        {loading ? (
          <Spinner label="Loading locations" />
        ) : error ? (
          <p className="banner banner--error" role="alert">
            {error}{' '}
            <Button variant="ghost" onClick={refresh}>
              Retry
            </Button>
          </p>
        ) : locations.length === 0 ? (
          <EmptyState title="No pickup locations are enabled right now." />
        ) : (
          locations.map((location) => (
            <div className="card" key={location.id}>
              <div className="card__title">
                <h3>{location.name}</h3>
                <span className="badge">{location.openSlots} slots</span>
              </div>
              <p className="muted">
                {location.openRuns} open run{location.openRuns === 1 ? '' : 's'}
                {location.openSlots === 0 ? ' • full right now' : ''}
              </p>
            </div>
          ))
        )}
        <p className="faint">Updated {new Date(now).toLocaleTimeString()}.</p>
      </section>

      <section className="stack">
        <h2>Notices</h2>
        {/* Comms is not integrated. The UI says unavailable rather than
            inventing a delivery or an unread count. */}
        <p className="muted">
          Notices and chat are not connected yet. Nothing has been sent to you.
        </p>
        <Button variant="ghost" block onClick={() => nav.go({ name: 'notices' })}>
          Open notices
        </Button>
      </section>
    </div>
  )
}