import { useCallback, useEffect, useState } from 'react'

/**
 * Navigation.
 *
 * No URL carries a parcel label or a handover code, and nothing private is
 * stored anywhere but the server session. The route names here are the ones the
 * team agreed to share, so a second developer can pick up a screen without
 * renaming anything.
 */
export type View =
  | { name: 'home' }
  | { name: 'ask'; runId?: string }
  | { name: 'newRun' }
  | { name: 'runs' }
  | { name: 'run'; runId: string }
  | { name: 'quests'; tab: QuestTab }
  | { name: 'quest'; questId: string }
  | { name: 'notices' }

export type QuestTab = 'pending' | 'active' | 'history'

export interface Nav {
  view: View
  go: (view: View) => void
  replace?: (view: View) => void
  back: () => void
  canGoBack: boolean
}

function pathFor(view: View) {
  switch (view.name) {
    case 'home': return '/'
    case 'quests': return '/quests/' + view.tab
    case 'quest': return '/quest/' + view.questId
    case 'run': return '/run/' + view.runId
    default: return '/' + view.name
  }
}

function currentView(): View {
  const [, name, id] = window.location.pathname.split('/')
  if (name === 'ask' || name === 'runs' || name === 'newRun' || name === 'notices') return { name }
  if (name === 'quests' && (id === 'active' || id === 'history' || id === 'pending')) {
    return { name, tab: id }
  }
  if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    if (name === 'quest') return { name, questId: id }
    if (name === 'run') return { name, runId: id }
  }
  return { name: 'home' }
}

export function useNav(): Nav {
  const [view, setView] = useState(currentView)
  useEffect(() => {
    const pop = () => setView(currentView())
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [view])

  const replace = useCallback((next: View) => {
    if (pathFor(view) !== pathFor(currentView())) return
    window.history.replaceState(window.history.state, '', pathFor(next))
    setView(next)
  }, [view])
  const go = useCallback((next: View) => {
    if (pathFor(next) === window.location.pathname) return
    if (view.name === 'quests' && next.name === 'quests') return replace(next)
    window.history.pushState({ pingo: true }, '', pathFor(next))
    setView(next)
  }, [replace, view])
  const back = useCallback(() => {
    if (window.history.state?.pingo) window.history.back()
    else replace({ name: 'home' })
  }, [replace])
  return { view, go, replace, back, canGoBack: view.name !== 'home' }
}
