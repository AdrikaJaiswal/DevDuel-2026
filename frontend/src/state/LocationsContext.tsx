/**
 * Pickup locations.
 *
 * Shared so every screen shows the same open-slot counts. Locations with zero
 * open slots stay visible: the contract requires all enabled locations, and a
 * runner must be able to see that a gate is quiet rather than have it vanish.
 * Nothing here invents demand.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Location } from '../api/types'
import { useSession } from './SessionContext'
import { usePolling } from './usePolling'

interface LocationsValue {
  locations: Location[]
  byId: Map<string, Location>
  loading: boolean
  error: string | null
  isOnline: boolean
  refresh: () => void
}

const LocationsContext = createContext<LocationsValue | null>(null)

export function LocationsProvider({ children }: { children: ReactNode }) {
  const { api, user } = useSession()
  const [locations, setLocations] = useState<Location[]>([])
  const [settled, setSettled] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const task = useCallback(async () => {
    const next = await api.locations()
    setLocations(next)
    setError(null)
    setSettled(true)
  }, [api])

  const polling = usePolling(task, { intervalMs: 5000, enabled: Boolean(user) })

  // An anonymous or signed-out viewer has no locations and must not show a
  // spinner for data that will never arrive.
  useEffect(() => {
    if (!user) {
      setLocations([])
      setSettled(false)
      setError(null)
    }
  }, [user])

  useEffect(() => {
    if (polling.hasError) setError('Could not refresh pickup locations.')
  }, [polling.hasError])

  const byId = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations])

  const value = useMemo<LocationsValue>(
    () => ({
      locations,
      byId,
      loading: Boolean(user) && !settled && !error,
      error,
      isOnline: polling.isOnline,
      refresh: polling.refresh,
    }),
    [locations, byId, user, settled, error, polling.isOnline, polling.refresh],
  )

  return <LocationsContext.Provider value={value}>{children}</LocationsContext.Provider>
}

export function useLocations(): LocationsValue {
  const value = useContext(LocationsContext)
  if (!value) throw new Error('useLocations must be used inside LocationsProvider')
  return value
}