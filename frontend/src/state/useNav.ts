import { useCallback, useMemo, useState } from 'react'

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
  back: () => void
  canGoBack: boolean
}

export function useNav(initial: View = { name: 'home' }): Nav {
  const [stack, setStack] = useState<View[]>([initial])

  const go = useCallback((view: View) => {
    setStack((current) => {
      const top = current[current.length - 1]
      // Re-picking the current view is a no-op, not a new history entry.
      if (top.name === view.name && JSON.stringify(top) === JSON.stringify(view)) return current
      return [...current, view]
    })
  }, [])

  const back = useCallback(() => {
    setStack((current) => (current.length > 1 ? current.slice(0, -1) : current))
  }, [])

  const view = stack[stack.length - 1]

  return useMemo(
    () => ({ view, go, back, canGoBack: stack.length > 1 }),
    [view, go, back, stack.length],
  )
}