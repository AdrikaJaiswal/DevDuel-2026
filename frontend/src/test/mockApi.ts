/**
 * A tiny in-memory stand-in for the PINGO API.
 *
 * Fixtures only. This exists so component tests can exercise real request
 * shapes without a server, and it is never imported by the app: the live UI
 * must show "unavailable" rather than fake data when comms is not connected.
 *
 * Everything it returns matches the shapes in frontend/CONTRACT.md exactly.
 */

import { vi } from 'vitest'
import type { Location, Quest, Run, Session, User } from '../api/types'

export const DEMO_USER: User = { id: 'u-requester', alias: 'requester_1' }
const OTHER: User = { id: 'u-runner', alias: 'runner_1' }

export const LOCATIONS: Location[] = [
  { id: 'l-main', name: 'Main Gate', openRuns: 1, openSlots: 2 },
  { id: 'l-north', name: 'North Parcel Desk', openRuns: 0, openSlots: 0 },
]

export const RUN: Run = {
  id: 'r-1',
  runner: OTHER,
  locationId: 'l-main',
  capacity: 2,
  available: 1,
  status: 'OPEN',
  expiresAt: '2026-12-29T13:00:00Z',
}

export function quest(overrides: Partial<Quest> = {}): Quest {
  return {
    id: 'q-1',
    requester: DEMO_USER,
    locationId: 'l-main',
    size: 'SMALL',
    status: 'PENDING',
    runId: null,
    runner: null,
    expiresAt: '2026-12-29T13:30:00Z',
    holdUntil: null,
    assignmentId: null,
    onHold: false,
    updatedAt: '2026-12-29T12:00:00Z',
    ...overrides,
  }
}

export interface Recorded {
  method: string
  path: string
  body: unknown
  headers: Headers
}

export interface MockServer {
  calls: Recorded[]
  /** Bodies of every POST to a path, in order. */
  postsTo: (path: string) => unknown[]
  restore: () => void
}

/**
 * Routes are matched on the path after /api/v1. Unknown paths answer 404 so a
 * test that invents an endpoint fails loudly instead of passing quietly.
 */
export function installMockApi(handlers: {
  session?: Session
  locations?: Location[]
  myRuns?: Run[]
  runsFor?: Record<string, Run[]>
  candidates?: Quest[]
  detail?: Quest
  /**
   * A quest named `failStatus`/`failCode` would collide with Quest.status, so
   * the failure shape uses its own keys.
   */
  createQuest?: (
    body: Record<string, unknown>,
  ) => Quest | { failStatus: number; failCode: string }
}): MockServer {
  const calls: Recorded[] = []
  // Signed in by default: an anonymous viewer legitimately has no locations,
  // which would make every screen test fail for the wrong reason.
  const session: Session = handlers.session ?? { user: DEMO_USER, csrfToken: 'csrf-test' }

  const fetchMock = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input, 'http://localhost')
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const headers = new Headers(init.headers)
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method: init.method ?? 'GET', path, body, headers })

    const reply = (status: number, payload: unknown) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    const data = (payload: unknown) =>
      reply(200, { data: payload, serverTime: '2026-12-29T12:00:00Z' })

    if (path === '/health') return data({ ok: true })
    if (path === '/auth/logout') return data({ user: null, csrfToken: 'new-token' })
    if (path === '/auth/session') return data(session)

    if (init.method === 'POST' && path === '/auth/login') {
      return data({ user: DEMO_USER, csrfToken: 'csrf-test' })
    }

    if (path === '/locations') return data(handlers.locations ?? LOCATIONS)
    if (path === '/runs/mine') return data(handlers.myRuns ?? [])
    if (path === '/quests/mine') return data([])

    if (path === '/runs' && init.method === 'GET') {
      const locationId = url.searchParams.get('locationId') ?? ''
      return data(handlers.runsFor?.[locationId] ?? [RUN])
    }

    if (path.endsWith('/candidates')) return data(handlers.candidates ?? [])

    if (path === '/quests' && init.method === 'POST') {
      const result = handlers.createQuest
        ? handlers.createQuest(body as Record<string, unknown>)
        : quest()
      if ('failStatus' in result) {
        return reply(result.failStatus, {
          error: {
            code: result.failCode,
            message: `${result.failCode}: the run filled up`,
            fields: {},
          },
          serverTime: '2026-12-29T12:00:00Z',
        })
      }
      return reply(201, { data: result, serverTime: '2026-12-29T12:00:00Z' })
    }

    if (path === '/quests/q-1') {
      const target = handlers.detail ?? quest()
      return data({
        quest: target,
        parcelRef: target.status === 'PENDING' ? null : 'PKG-DEMO1',
        canChat: false,
      })
    }

    if (path === '/quests/q-1/code') {
      return data({ code: '004512', expiresAt: '2026-12-29T12:05:00Z' })
    }

    if (path === '/quests/q-1/verify') {
      return data(quest({ status: 'COMPLETED' }))
    }

    return reply(404, {
      error: { code: 'NOT_FOUND', message: 'Unknown in the mock', fields: {} },
      serverTime: '2026-12-29T12:00:00Z',
    })
  })

  vi.stubGlobal('fetch', fetchMock)

  return {
    calls,
    postsTo: (path: string) =>
      calls.filter((call) => call.method === 'POST' && call.path === path).map((call) => call.body),
    restore: () => {
      vi.unstubAllGlobals()
    },
  }
}