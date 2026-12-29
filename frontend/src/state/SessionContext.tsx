/**
 * Session.
 *
 * Owns the bootstrap: GET /auth/session runs on load whether or not anyone is
 * signed in, and the CSRF token it returns is the only copy the app keeps.
 * Nothing is written to localStorage, and no role is ever sent to the server.
 *
 * The contract splits two situations that look alike:
 *   - a failed login is a wrong username or password
 *   - a 401 on anything else means the session expired
 * The client keeps them apart; this file reacts only to the second.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ApiClient } from '../api/client'
import { createEndpoints, type Endpoints } from '../api/endpoints'
import { ApiError } from '../api/errors'
import type { User } from '../api/types'
import { resetServerClock, syncServerClock } from './serverClock'

interface SessionValue {
  /** 'loading' until the first bootstrap settles, even for an anonymous visitor. */
  status: 'loading' | 'ready'
  user: User | null
  bootstrapError: string | null
  /** True when logout could not reach the server. Sensitive UI must hide. */
  logoutFailed: boolean
  api: Endpoints
  client: ApiClient
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready'>('loading')
  const [bootstrapError, setBootstrapError] = useState<string | null>(null)
  const [logoutFailed, setLogoutFailed] = useState(false)

  // The transport needs to reach back into the session, and the session needs
  // the transport. A ref breaks that cycle without a stale closure.
  const handlers = useRef<{ rebootstrap: () => void }>({ rebootstrap: () => {} })

  const client = useMemo(
    () =>
      new ApiClient(
        {
          onServerTime: syncServerClock,
          // An expired session is not an error to display: re-bootstrap.
          onUnauthenticated: () => handlers.current.rebootstrap(),
          onCsrfFailure: () => handlers.current.rebootstrap(),
        },
      ),
    [],
  )

  const api = useMemo(() => createEndpoints(client), [client])
  const inFlight = useRef(false)

  const bootstrap = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      const session = await api.session()
      client.adoptSession(session)
      setUser(session.user)
      setBootstrapError(null)
    } catch (error) {
      setBootstrapError(
        error instanceof ApiError ? error.message : 'PINGO is unreachable right now.',
      )
    } finally {
      inFlight.current = false
      setStatus('ready')
    }
  }, [api, client])

  // Wiring a ref during render is a side effect, so it happens after commit.
  // The transport only calls this from a network callback, which cannot beat
  // the effect on the very first request.
  useEffect(() => {
    handlers.current.rebootstrap = () => {
      client.reset()
      resetServerClock()
      setUser(null)
      void bootstrap()
    }
  }, [client, bootstrap])

  // Bootstrap once on mount, including for anonymous visitors.
  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  const login = useCallback(
    async (username: string, password: string) => {
      const session = await api.login({ username, password })
      client.adoptSession(session)
      setUser(session.user)
      setLogoutFailed(false)
      setBootstrapError(null)
    },
    [api, client],
  )

  const logout = useCallback(async () => {
    try {
      const session = await api.logout()
      client.adoptSession(session)
      setUser(null)
      setLogoutFailed(false)
    } catch {
      // The server may not have revoked the session. Hide sensitive UI rather
      // than pretending we are signed out, and offer a retry.
      setLogoutFailed(true)
    }
    setUser(null)
    client.reset()
    resetServerClock()
  }, [api, client])

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user,
      bootstrapError,
      logoutFailed,
      api,
      client,
      login,
      logout,
      refresh: bootstrap,
    }),
    [status, user, bootstrapError, logoutFailed, api, client, login, logout, bootstrap],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside SessionProvider')
  return value
}