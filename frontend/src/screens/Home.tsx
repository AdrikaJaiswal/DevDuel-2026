import avatar from '../assets/avatar.svg'
import pickr from '../assets/pickr-button.svg'
import pingr from '../assets/pingr-button.svg'
import { PixelButton } from '../components/PixelButton'
import { useCallback, useState } from 'react'
import type { Quest } from '../api/types'
import { Button, EmptyState, Spinner } from '../components/ui'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { usePolling } from '../state/usePolling'
import type { Nav } from '../state/useNav'

function isActive(quest: Quest): boolean {
  return quest.status === 'ACCEPTED' || quest.status === 'COLLECTED'
}

export function Home({ nav }: { nav: Nav }) {
  const { user, api, logout, logoutFailed } = useSession()
  const { locations, loading, error, isOnline, refresh } = useLocations()
  const [activeCount, setActiveCount] = useState(0)
  const [unread, setUnread] = useState(false)

  const loadActive = useCallback(async () => {
    const [asRequester, asRunner, notices] = await Promise.all([
      api.myQuests('requester'),
      api.myQuests('runner'),
      api.notifications(),
    ])
    const seen = new Map<string, Quest>()
    for (const quest of [...asRequester, ...asRunner]) seen.set(quest.id, quest)
    setActiveCount([...seen.values()].filter(isActive).length)
    setUnread(notices.items.some((item) => !item.read))
  }, [api])

  const polling = usePolling(loadActive, { intervalMs: 5000, enabled: Boolean(user) })

  return (
    <div className="app home">
      <header className="app__header">
        <Button variant="ghost" onClick={() => nav.go({ name: 'notices' })}>
          {unread && <span className="alert-mark" aria-label="Unread">!! </span>}Notices
        </Button>
        <Button variant="ghost" disabled={!isOnline} onClick={() => void logout()}>Log out</Button>
      </header>
      {logoutFailed && (
        <p className="banner banner--error" role="alert">Logout was not confirmed. Try again.</p>
      )}
      <div className="profile">
        <img className="avatar" alt="" src={avatar} />
        <h1 className="alias">{user?.alias}</h1>
      </div>

      <section className="stack">
        <h2>Pickup locations</h2>
        {loading ? <Spinner label="Loading locations" /> : error ? (
          <p role="alert">{error} <Button variant="ghost" onClick={refresh}>Retry</Button></p>
        ) : locations.length === 0 ? (
          <EmptyState title="No pickup locations are enabled right now." />
        ) : locations.map((location) => (
          <div key={location.id} className="location">
            <span>{location.name}</span>
            <span className={location.openSlots ? 'available' : 'muted'}>
              {location.openSlots} free · {location.openRuns} run{location.openRuns === 1 ? '' : 's'}
            </span>
          </div>
        ))}
      </section>

      <div className="home-actions">
        <PixelButton type="button" onClick={() => nav.go({ name: 'newRun' })}>
          <img src={pickr} alt="PICKR" />Collect for others
        </PixelButton>
        <PixelButton type="button" onClick={() => nav.go({ name: 'ask' })}>
          <img src={pingr} alt="PINGR" />Request pickup
        </PixelButton>
      </div>

      <section className="stack">
        <h2>Your work</h2>
        {polling.hasError ? (
          <p role="alert">Activity unavailable. <Button variant="ghost" onClick={polling.refresh}>Retry</Button></p>
        ) : activeCount > 0 ? (
          <Button block onClick={() => nav.go({ name: 'quests', tab: 'active' })}>
            {activeCount} parcel{activeCount === 1 ? '' : 's'} in progress
          </Button>
        ) : null}
        <div className="row home-links">
          <Button variant="ghost" onClick={() => nav.go({ name: 'runs' })}>Your runs</Button>
          <Button variant="ghost" onClick={() => nav.go({ name: 'quests', tab: 'pending' })}>
            Parcels &amp; history
          </Button>
        </div>
      </section>
    </div>
  )
}
