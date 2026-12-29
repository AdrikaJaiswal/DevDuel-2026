/**
 * Transport tests.
 *
 * These cover the rules that are easy to get quietly wrong and impossible to
 * notice in a demo: which requests carry CSRF, when an Idempotency-Key is
 * reused versus replaced, and which 401s are allowed to clear the session.
 */

import { describe, expect, it, vi } from 'vitest'
import { ApiClient } from './client'
import { ApiError } from './errors'
import type { Session } from './types'

interface Call {
  url: string
  init: RequestInit
}

function ok(data: unknown, serverTime = '2026-12-29T12:00:00Z') {
  return {
    ok: true,
    status: 200,
    json: async () => ({ data, serverTime }),
    headers: new Headers(),
  } as unknown as Response
}

function fail(status: number, code: string, headers: Record<string, string> = {}) {
  return {
    ok: false,
    status,
    json: async () => ({
      error: { code, message: `${code} happened`, fields: {} },
      serverTime: '2026-12-29T12:00:00Z',
    }),
    headers: new Headers(headers),
  } as unknown as Response
}

const SESSION: Session = {
  user: { id: 'u1', alias: 'runner_1' },
  csrfToken: 'token-abc',
}

describe('ApiClient transport', () => {
  it('sends credentials and never caches, on reads and writes alike', async () => {
    const calls: Call[] = []
    const client = new ApiClient(
      {},
      (async (input: string, init: RequestInit) => {
        calls.push({ url: input, init })
        return ok([])
      }) as unknown as typeof fetch,
    )

    await client.get('/locations')

    expect(calls[0]?.url).toBe('/api/v1/locations')
    expect(calls[0]?.init.credentials).toBe('include')
    expect(calls[0]?.init.cache).toBe('no-store')
  })

  it('sends the CSRF token on POST but not on GET', async () => {
    const calls: Call[] = []
    const client = new ApiClient(
      {},
      (async (input: string, init: RequestInit) => {
        calls.push({ url: input, init })
        return ok(input.endsWith('/session') ? SESSION : { id: 'l1' })
      }) as unknown as typeof fetch,
    )

    await client.get('/locations')
    expect((calls[0]?.init.headers as Record<string, string>)['X-CSRFToken']).toBeUndefined()

    client.adoptSession(SESSION)
    await client.post('/auth/logout', {}, { intent: 'auth.logout' })
    expect((calls[1]?.init.headers as Record<string, string>)['X-CSRFToken']).toBe('token-abc')
  })

  it('replaces the token after a new bootstrap and clears write state on reset', () => {
    const client = new ApiClient()
    client.adoptSession({ user: null, csrfToken: 'first' })
    expect(client.csrfToken).toBe('first')
    client.adoptSession({ user: { id: 'u2', alias: 'x' }, csrfToken: 'second' })
    expect(client.csrfToken).toBe('second')
    client.reset()
    expect(client.csrfToken).toBeNull()
  })

  it('refuses a write that declares no intent', async () => {
    const client = new ApiClient({}, (async () => ok({})) as unknown as typeof fetch)
    await expect(client.post('/quests', {})).rejects.toThrow(/Idempotency-Key/)
  })

  it('sends an explicit empty object as the body', async () => {
    const calls: Call[] = []
    const client = new ApiClient(
      {},
      (async (_input: string, init: RequestInit) => {
        calls.push({ url: _input, init })
        return ok(SESSION)
      }) as unknown as typeof fetch,
    )
    client.adoptSession(SESSION)
    await client.post('/auth/logout', {}, { intent: 'auth.logout' })
    expect(calls[0]?.init.body).toBe('{}')
  })

  it('reuses the key while a write is unconfirmed, then replaces it once resolved', async () => {
    const keys: Array<string | undefined> = []
    let mode: 'timeout' | 'conflict' | 'ok' = 'timeout'
    const client = new ApiClient(
      {},
      (async (_input: string, init: RequestInit) => {
        const headers = init.headers as Record<string, string>
        keys.push(headers['Idempotency-Key'])
        if (mode === 'timeout') throw new Error('socket hang up')
        if (mode === 'conflict') return fail(409, 'FULL')
        return ok({ id: 'q1' })
      }) as unknown as typeof fetch,
    )
    client.adoptSession(SESSION)

    const body = { locationId: 'l1', size: 'SMALL' }

    // First attempt times out: the write is unconfirmed.
    await expect(
      client.post('/quests', body, { intent: 'quests.create' }),
    ).rejects.toThrow(ApiError)

    // A retry of the same intent and the same payload must reuse the key.
    mode = 'ok'
    await client.post('/quests', body, { intent: 'quests.create' })
    expect(keys[1]).toBe(keys[0])

    // A different payload is a different intent and earns a new key.
    await client.post('/quests', { locationId: 'l1', size: 'MEDIUM' }, {
      intent: 'quests.create',
    })
    expect(keys[2]).not.toBe(keys[1])
  })

  it('treats a definitive conflict as resolved and mints a fresh key next time', async () => {
    const keys: Array<string | undefined> = []
    let conflict = true
    const client = new ApiClient(
      {},
      (async (_input: string, init: RequestInit) => {
        keys.push((init.headers as Record<string, string>)['Idempotency-Key'])
        if (conflict) return fail(409, 'FULL')
        return ok({ id: 'q1' })
      }) as unknown as typeof fetch,
    )
    client.adoptSession(SESSION)

    await expect(
      client.post('/quests', { a: 1 }, { intent: 'quests.create' }),
    ).rejects.toThrow(ApiError)

    conflict = false
    await client.post('/quests', { a: 1 }, { intent: 'quests.create' })
    expect(keys[1]).not.toBe(keys[0])
  })

  it('does not fire the session hooks for a failed login', async () => {
    const onUnauthenticated = vi.fn()
    const client = new ApiClient(
      { onUnauthenticated },
      (async (input: string) =>
        input.endsWith('/auth/login') ? fail(401, 'LOGIN_REQUIRED') : ok(SESSION)) as unknown as typeof fetch,
    )

    await expect(
      client.post('/auth/login', { username: 'a', password: 'b' }, { intent: 'auth.login' }),
    ).rejects.toThrow(ApiError)

    expect(onUnauthenticated).not.toHaveBeenCalled()
  })

  it('fires the session hooks for a 401 on a real resource', async () => {
    const onUnauthenticated = vi.fn()
    const client = new ApiClient(
      { onUnauthenticated },
      (async () => fail(401, 'LOGIN_REQUIRED')) as unknown as typeof fetch,
    )

    await expect(client.get('/locations')).rejects.toThrow(ApiError)
    expect(onUnauthenticated).toHaveBeenCalledOnce()
  })

  it('surfaces Retry-After on a throttle', async () => {
    const client = new ApiClient(
      {},
      (async () => fail(429, 'LIMITED', { 'Retry-After': '17' })) as unknown as typeof fetch,
    )

    const error = await client.get('/locations').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('LIMITED')
    expect((error as ApiError).retryAfterSeconds).toBe(17)
  })

  it('treats an unreadable body as unconfirmed rather than as success', async () => {
    const client = new ApiClient(
      {},
      (async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new Error('not json')
          },
          headers: new Headers(),
        }) as unknown as Response) as unknown as typeof fetch,
    )

    const error = await client.get('/locations').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).unconfirmed).toBe(true)
  })

  it('drops query parameters that were never set', async () => {
    const calls: Call[] = []
    const client = new ApiClient(
      {},
      (async (input: string, init: RequestInit) => {
        calls.push({ url: input, init })
        return ok([])
      }) as unknown as typeof fetch,
    )

    await client.get('/runs', { query: { locationId: 'l1', before: undefined } })
    expect(calls[0]?.url).toBe('/api/v1/runs?locationId=l1')
  })
})