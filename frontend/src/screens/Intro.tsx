import intro from '../assets/intro.svg'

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
    <main className="welcome">
      <div className="welcome__frame">
        <img src={intro} alt="Introducing PINGO. No texts. Just tap." />
        <button className="welcome__play" type="button" aria-label="Play" onClick={play} />
      </div>
    </main>
  )
}
