/**
 * App shell.
 *
 * Routing is a small in-memory stack rather than a URL router, deliberately:
 * no parcel label, handover code or quest id ever reaches a URL, a referrer or
 * a browser history entry that could be shared by accident.
 *
 * Switching between the runner view and the requester view never changes who is
 * signed in and never sends a role to the server.
 */

import { useState } from 'react'
import { Button, Spinner } from './components/ui'
import { Ask } from './screens/Ask'
import { hasSeenIntro, Intro } from './screens/Intro'
import { Home } from './screens/Home'
import { NewRun } from './screens/NewRun'
import { Notices } from './screens/Notices'
import { QuestDetail } from './screens/QuestDetail'
import { Quests } from './screens/Quests'
import { RunDetail } from './screens/RunDetail'
import { Runs } from './screens/Runs'
import { SignIn } from './screens/SignIn'
import { LocationsProvider } from './state/LocationsContext'
import { useOnline } from './state/usePolling'
import { useSession } from './state/SessionContext'
import { useNav } from './state/useNav'

function Shell() {
  const nav = useNav()

  switch (nav.view.name) {
    case 'home':
      return <Home nav={nav} />
    case 'ask':
      return <Ask nav={nav} initialRunId={nav.view.runId} />
    case 'newRun':
      return <NewRun nav={nav} />
    case 'runs':
      return <Runs nav={nav} />
    case 'run':
      return <RunDetail key={nav.view.runId} nav={nav} runId={nav.view.runId} />
    case 'quests':
      return <Quests nav={nav} tab={nav.view.tab} />
    case 'quest':
      return <QuestDetail key={nav.view.questId} nav={nav} questId={nav.view.questId} />
    case 'notices':
      return <Notices nav={nav} />
  }
}

export function App() {
  const { status, user, bootstrapError, refresh, expired } = useSession()
  const online = useOnline()
  const [showIntro, setShowIntro] = useState(() => !hasSeenIntro())

  if (status === 'loading') {
    return (
      <div className="app" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span className="logo">P!NGO</span>
        <Spinner label="Checking your session" />
      </div>
    )
  }

  if (bootstrapError) {
    return (
      <div className="app" style={{ justifyContent: 'center' }}>
        <span className="logo">P!NGO</span>
        <div className="banner banner--error" role="alert">
          <strong>PINGO is unreachable</strong>
          <div>{bootstrapError}</div>
          <Button variant="primary" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
        <p className="faint">
          Reconnect to check your session and the latest parcel status.
        </p>
      </div>
    )
  }

  if (!user) {
    // An anonymous visitor sees the intro once. Everyone else goes straight to
    // sign-in. Nothing is stored, so this is only a UI preference. Once login
    // succeeds this component re-renders with a user and moves on by itself.
    return showIntro && !expired ? (
      <Intro onPlay={() => setShowIntro(false)} />
    ) : (
      <SignIn onSignedIn={() => undefined} />
    )
  }

  return (
    <LocationsProvider key={user.id}>
      {!online && <div className="offline" role="alert">Offline • Showing the last update. Reconnect to make changes.</div>}
      <Shell />
    </LocationsProvider>
  )
}