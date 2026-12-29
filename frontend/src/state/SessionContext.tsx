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
import type { Session, User } from '../api/types'
import { resetServerClock, syncServerClock } from './serverClock'

interface SessionValue {
  /** 'loading' until the first bootstrap settles, even for an anonymous visitor. */
  status: 'loading' | 'ready'
  user: User | null
  bootstrapError: string | null
  /** True when logout could not reach the server. Sensitive UI must hide. */
  logoutFailed: boolean
  expired: boolean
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
  const [expired, setExpired] = useState(false)
  const [logoutFailed, setLogoutFailed] = useState(false)

  // The transport needs to reach back into the session, and the session needs
  // the transport. A ref breaks that cycle without a stale closure.
  const handlers = useRef<(expired: boolean) => void>(() => {})
  const client = useMemo(() => new ApiClient({
    onServerTime: syncServerClock,
    onUnauthenticated: () => handlers.current(true),
    onCsrfFailure: () => handlers.current(false),
  }), [])
  const api = useMemo(() => createEndpoints(client), [client])
  const generation = useRef(0)
  const checking = useRef(false)
  const channel = useRef<BroadcastChannel | null>(null)

  const adopt = useCallback((session: Session) => {
    if (!session.csrfToken || (session.user !== null && !session.user?.id)) {
      throw new ApiError({ code: 'UNPARSEABLE', message: 'Unexpected session response.' })
    }
    client.adoptSession(session)
    if (session.user) setExpired(false)
    setUser(session.user)
    setBootstrapError(null)
    setStatus('ready')
  }, [client])

  const clear = useCallback(() => {
    generation.current++
    checking.current = false
    client.reset()
    resetServerClock()
    setUser(null)
    setStatus('loading')
    window.history.replaceState(null, '', '/')
  }, [client])

  const bootstrap = useCallback(async () => {
    if (checking.current) return
    checking.current = true
    const ticket = ++generation.current
    try {
      const session = await api.session()
      if (ticket !== generation.current) return
      adopt(session)
      // Probe DB readiness only after the initial session handshake.
      void api.health().catch((error: unknown) => {
        if (ticket === generation.current && error instanceof ApiError && error.status === 503) {
          setBootstrapError(error.message)
        }
      })
    } catch (error) {
      if (ticket !== generation.current) return
      setBootstrapError(error instanceof ApiError ? error.message : 'PINGO is unreachable right now.')
      setStatus('ready')
    } finally {
      if (ticket === generation.current) checking.current = false
    }
  }, [api, adopt])

  useEffect(() => {
    handlers.current = (invalid) => {
      if (invalid) {
        clear()
        setExpired(true)
      }
      void bootstrap()
    }
    void bootstrap()
    if (typeof BroadcastChannel === 'undefined') return
    const updates = new BroadcastChannel('pingo.session')
    channel.current = updates
    updates.onmessage = () => handlers.current(true)
    return () => {
      updates.close()
      channel.current = null
    }
  }, [bootstrap, clear])

  const login = useCallback(async (username: string, password: string) => {
    const ticket = ++generation.current
    checking.current = false
    try {
      const session = await api.login({ username, password })
      if (ticket !== generation.current) return
      if (!session.user) throw new ApiError({ code: 'UNPARSEABLE', message: 'Sign-in unconfirmed.' })
      adopt(session)
      setLogoutFailed(false)
      channel.current?.postMessage('changed')
    } catch (cause) {
      if (ticket === generation.current && cause instanceof ApiError && cause.unconfirmed) {
        void bootstrap()
      }
      throw cause
    }
  }, [api, adopt, bootstrap])

  const logout = useCallback(async () => {
    const ticket = ++generation.current
    checking.current = false
    setStatus('loading')
    setLogoutFailed(true)
    try {
      const session = await api.logout()
      if (ticket !== generation.current) return
      if (session.user !== null) throw new Error()
      clear()
      setExpired(false)
      adopt(session)
      setLogoutFailed(false)
      channel.current?.postMessage('changed')
    } catch {
      if (ticket !== generation.current) return
      clear()
      setBootstrapError('Logout unconfirmed. Check your connection and retry before leaving this device.')
      setStatus('ready')
    }
  }, [api, clear, adopt])

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user,
      bootstrapError,
      logoutFailed,
      expired,
      api,
      client,
      login,
      logout,
      refresh: bootstrap,
    }),
    [status, user, bootstrapError, logoutFailed, expired, api, client, login, logout, bootstrap],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside SessionProvider')
  return value
}