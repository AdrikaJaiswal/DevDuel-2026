/**
 * Transport tests.
 *
 * These cover the rules that are easy to get quietly wrong and impossible to
 * notice in a demo: which requests carry CSRF, when an Idempotency-Key is
 * reused versus replaced, and which 401s are allowed to clear the session.
 */

import { describe, expect, it, vi } from 'vitest'
import { createEndpoints } from './endpoints'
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

    client.adoptSession({ user: null, csrfToken: 'initial' })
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
describe('write isolation', () => {
  const path = '/quests/q/messages'
  const options = { intent: 'send' }
  const first = { assignmentId: 'a', body: 'First' }
  const second = { ...first, body: 'Second' }

  it('coalesces matching pending bodies only, even after same-user CSRF refresh', async () => {
    const finish: Array<(response: Response) => void> = []
    const client = new ApiClient({}, () => new Promise((resolve) => finish.push(resolve)))
    client.adoptSession(SESSION)
    const a = client.post(path, first, options)
    const b = client.post(path, second, options)
    client.adoptSession({ ...SESSION, csrfToken: 'new' })
    const duplicate = client.post(path, { body: first.body, assignmentId: 'a' }, options)
    expect(finish).toHaveLength(2)
    finish[0](ok(first))
    expect(await Promise.all([a, duplicate])).toEqual([first, first])
    const alsoB = client.post(path, second, options)
    expect(finish).toHaveLength(2)
    finish[1](ok(second))
    expect(await Promise.all([b, alsoB])).toEqual([second, second])
  })

  it('retains independent uncertain operations across service errors and CSRF refresh', async () => {
    const headers: Headers[] = []
    const csrf = vi.fn()
    const time = vi.fn()
    const client = new ApiClient({ onCsrfFailure: csrf, onServerTime: time }, async (_, init) => {
      headers.push(new Headers(init.headers))
      if (headers.length === 1) throw new Error()
      if (headers.length === 2) return fail(503, 'UNAVAILABLE')
      if (headers.length === 3) return fail(403, 'CSRF')
      return ok(first)
    })
    client.adoptSession(SESSION)
    for (const body of [first, second, first]) {
      await expect(client.post(path, body, options)).rejects.toThrow(ApiError)
    }
    expect(csrf).toHaveBeenCalledOnce()
    expect(time).toHaveBeenCalledTimes(2)
    client.adoptSession({ ...SESSION, csrfToken: 'rotated' })
    await client.post(path, first, options)
    await client.post(path, second, options)
    const keys = headers.map((h) => h.get('Idempotency-Key'))
    expect(keys[0]).toMatch(/^[a-f0-9-]{36}$/)
    expect(keys[1]).not.toBe(keys[0])
    expect(keys.slice(2)).toEqual([keys[0], keys[0], keys[1]])
    expect(headers[3].get('X-CSRFToken')).toBe('rotated')
  })

  it('discards late responses and never deletes work in a new session', async () => {
    const finish: Array<(response: Response) => void> = []
    const expired = vi.fn()
    const client = new ApiClient({ onUnauthenticated: expired }, () =>
      new Promise((resolve) => finish.push(resolve)))
    client.adoptSession(SESSION)
    const old = client.post(path, first, options)
    const oldRead = client.get(path)
    client.reset()
    client.adoptSession(SESSION)
    const current = client.post(path, first, options)
    finish[0](ok(first))
    finish[1](fail(401, 'LOGIN_REQUIRED'))
    await expect(old).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' })
    await expect(oldRead).rejects.toMatchObject({ code: 'LOGIN_REQUIRED' })
    expect(expired).not.toHaveBeenCalled()
    const retry = client.post(path, first, options)
    expect(finish).toHaveLength(3)
    finish[2](ok(first))
    await Promise.all([retry, current])
  })

  it('exempts auth from intent tracking and requires CSRF', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      expect(headers.get('X-CSRFToken')).toEqual(SESSION.csrfToken)
      expect(headers.has('Idempotency-Key')).toBe(false)
      return ok(SESSION)
    })
    const client = new ApiClient({}, fetcher)
    await expect(client.post('/auth/login', {})).rejects.toMatchObject({ code: 'CSRF' })
    client.adoptSession(SESSION)
    await client.post('/auth/login', {})
    await client.post('/auth/logout', {})
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('blocks repeated throttled calls and rejects malformed successful replies', async () => {
    const fetcher = vi.fn(async () => fail(429, 'LIMITED', { 'Retry-After': '42' }))
    const client = new ApiClient({}, fetcher)
    await expect(client.get(path)).rejects.toMatchObject({ status: 429 })
    await expect(client.get(path)).rejects.toMatchObject({ status: 429 })
    expect(fetcher).toHaveBeenCalledOnce()
    for (const response of [ok(null), ok({}, 'bad'), Response.json('error')]) {
      fetcher.mockResolvedValueOnce(response)
      await expect(client.get('/health')).rejects.toMatchObject({ code: 'UNPARSEABLE' })
    }
  })

  it('times out with a caller signal attached and frees the pending request', async () => {
    vi.useFakeTimers()
    try {
      const client = new ApiClient({}, (_, init) => new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('private')))
      }))
      const controller = new AbortController()
      const result = client.get(path, { signal: controller.signal })
      const check = expect(result).rejects.toMatchObject({ code: 'NETWORK' })
      await vi.advanceTimersByTimeAsync(20_000)
      await check
      const next = client.get(path, { signal: controller.signal })
      controller.abort()
      await expect(next).rejects.toMatchObject({ code: 'NETWORK' })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('endpoint responses', () => {
  it('keeps the retry key after a malformed acknowledgement or service throttle', async () => {
    const keys: (string | null)[] = []
    const client = new ApiClient({}, async (_, init) => {
      keys.push(new Headers(init.headers).get('Idempotency-Key'))
      if (keys.length === 1) return ok({})
      if (keys.length === 2) return fail(503, 'UNAVAILABLE', { 'Retry-After': '4' })
      return ok({ id: 'id', status: 'OPEN' })
    })
    client.adoptSession(SESSION)
    const { report } = createEndpoints(client)
    const submit = () => report('q', { reason: 'UNSAFE' })
    vi.useFakeTimers()
    try {
      await expect(submit()).rejects.toMatchObject({ code: 'UNPARSEABLE' })
      await expect(submit()).rejects.toMatchObject({ status: 503, unconfirmed: true })
      await expect(submit()).rejects.toMatchObject({ status: 429 })
      await vi.advanceTimersByTimeAsync(4_000)
      await expect(submit()).resolves.toMatchObject({ status: 'OPEN' })
      expect(keys).toHaveLength(3)
      expect(new Set(keys).size).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rejects a message page containing another assignment', async () => {
    const item = { id: 'm', assignmentId: 'old', sender: SESSION.user, body: 'Private', createdAt: '2026-12-29T12:00:00Z' }
    const client = new ApiClient({}, async () => ok({ items: [item], next: null }))
    client.adoptSession(SESSION)
    await expect(createEndpoints(client).messages('q', 'new')).rejects.toMatchObject({ code: 'UNPARSEABLE' })
  })

  it('uses secure random bytes when randomUUID is unavailable', async () => {
    const random = vi.fn((buffer: Uint8Array) => buffer.fill(255))
    vi.stubGlobal('crypto', { getRandomValues: random })
    try {
      const client = new ApiClient({}, async (_, init) => {
        expect(new Headers(init.headers).get('Idempotency-Key')).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
        return ok({})
      })
      client.adoptSession(SESSION)
      await client.post('/quests', {}, { intent: 'create' })
      expect(random).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([400, 403, 404, 409, 410])('surfaces HTTP %s with sanitized fields', async (status) => {
    const client = new ApiClient({}, async () => Response.json({
      serverTime: '2026-12-29T12:00:00Z',
      error: { code: status === 410 ? 'EXPIRED' : 'INVALID', message: 'Check this parcel.', fields: { size: 'Invalid size', raw: {} } },
    }, { status }))
    await expect(client.get('/quests/q')).rejects.toMatchObject({
      status, message: 'Check this parcel.', fields: { size: 'Invalid size' }, definitive: true,
    })
  })
})

it('does not bootstrap recursively on a proxy 401 for a public resource', async () => {
  const onUnauthenticated = vi.fn()
  const client = new ApiClient({ onUnauthenticated }, async () => fail(401, 'LOGIN_REQUIRED'))
  for (const path of ['/auth/session', '/health']) {
    await expect(client.get(path)).rejects.toMatchObject({ status: 401 })
  }
  expect(onUnauthenticated).not.toHaveBeenCalled()
})
