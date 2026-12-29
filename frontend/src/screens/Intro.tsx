import { Button } from '../components/ui'

const SEEN_KEY = 'pingo.introSeen'

/** Returning users can skip the intro. A UI preference, never a session. */
export function hasSeenIntro(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function Intro({ onPlay }: { onPlay: () => void }) {
  const play = () => {
    try {
      sessionStorage.setItem(SEEN_KEY, '1')
    } catch {
      // Private browsing. Showing the intro again costs nothing.
    }
    onPlay()
  }

  return (
    <div className="app" style={{ justifyContent: 'center' }}>
      <header className="stack stack--tight">
        <span className="logo">P!NGO</span>
        <h1>Campus parcel pickup</h1>
      </header>

      <hr className="rule" />

      <p className="muted">
        Ask someone already going your way to collect a prepaid parcel. Or carry one for
        someone else on your route.
      </p>
      <p className="faint">
        No text. Just tap. PINGO never sees a courier code, a phone number or an order id.
      </p>

      <Button variant="primary" block onClick={play}>
        PLAY
      </Button>
    </div>
  )
}