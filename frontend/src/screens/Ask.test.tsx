/**
 * Request pickup.
 *
 * The difference between an open request and a targeted one is a single
 * omitted field, and getting it wrong is invisible in a demo: the server would
 * create a hold the requester never asked for. These tests pin that down.
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { LocationsProvider } from '../state/LocationsContext'
import { SessionProvider } from '../state/SessionContext'
import type { Nav } from '../state/useNav'
import { installMockApi, type MockServer } from '../test/mockApi'
import { Ask, PARCEL_REF_PATTERN } from './Ask'

const nav: Nav = {
  view: { name: 'ask' },
  go: () => undefined,
  back: () => undefined,
  canGoBack: false,
}

let server: MockServer | null = null

function renderAsk() {
  return render(
    <SessionProvider>
      <LocationsProvider>
        <Ask nav={nav} />
      </LocationsProvider>
    </SessionProvider>,
  )
}

async function fillBasics(user: ReturnType<typeof userEvent.setup>) {
  // The chooser is disabled until locations arrive, so wait for a real option
  // rather than for the control to exist.
  await screen.findByRole('option', { name: /Main Gate/ })
  await user.selectOptions(screen.getByLabelText('Pickup location'), 'l-main')
  await user.type(screen.getByLabelText('Parcel label'), 'pkg-demo1')
  await user.click(screen.getByRole('checkbox', { name: /prepaid/i }))
  await user.click(screen.getByRole('checkbox', { name: /authorised/i }))
}

afterEach(() => {
  server?.restore()
  server = null
})

describe('parcel label', () => {
  it('accepts the contract pattern and rejects everything else', () => {
    expect(PARCEL_REF_PATTERN.test('PKG-DEMO1')).toBe(true)
    expect(PARCEL_REF_PATTERN.test('PKG-ABC')).toBe(false) // too short
    expect(PARCEL_REF_PATTERN.test('PKG-ABCDEFGHIJKLM')).toBe(false) // too long
    expect(PARCEL_REF_PATTERN.test('pkg-demo1')).toBe(false) // lowercase
    expect(PARCEL_REF_PATTERN.test('ORDER-1234')).toBe(false) // not a PINGO label
    expect(PARCEL_REF_PATTERN.test('PKG-12345')).toBe(true)
  })
})

describe('request pickup', () => {
  it('omits runId entirely for an open request', async () => {
    server = installMockApi({})
    const user = userEvent.setup()
    renderAsk()
    await fillBasics(user)

    await user.click(screen.getByRole('button', { name: /post an open request/i }))

    // A generous timeout: the default 1s flakes when the machine is busy.
    await waitFor(() => expect(server?.postsTo('/quests')).toHaveLength(1), { timeout: 5000 })
    const body = server?.postsTo('/quests')[0] as Record<string, unknown>
    expect(body).toMatchObject({
      locationId: 'l-main',
      size: 'SMALL',
      parcelRef: 'PKG-DEMO1',
      prepaid: true,
      authorized: true,
    })
    // The key must be absent, not null. Null would be a different intent.
    expect('runId' in body).toBe(false)
  })

  it('sends runId when a specific route is chosen', async () => {
    server = installMockApi({})
    const user = userEvent.setup()
    renderAsk()
    await fillBasics(user)

    await user.selectOptions(screen.getByLabelText(/send to a runner/i), 'r-1')
    expect(await screen.findByText(/holds a slot, it does not assign a runner/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /reserve a slot/i }))

    await waitFor(() => expect(server?.postsTo('/quests')).toHaveLength(1), { timeout: 5000 })
    const body = server?.postsTo('/quests')[0] as Record<string, unknown>
    expect(body.runId).toBe('r-1')
  })

  it('refuses to submit without both confirmations', async () => {
    server = installMockApi({})
    const user = userEvent.setup()
    renderAsk()
    await screen.findByRole('option', { name: /Main Gate/ })
    await user.selectOptions(screen.getByLabelText('Pickup location'), 'l-main')
    await user.type(screen.getByLabelText('Parcel label'), 'PKG-DEMO1')

    expect(screen.getByRole('button', { name: /post an open request/i })).toBeDisabled()

    await user.click(screen.getByRole('checkbox', { name: /prepaid/i }))
    expect(screen.getByRole('button', { name: /post an open request/i })).toBeDisabled()

    await user.click(screen.getByRole('checkbox', { name: /authorised/i }))
    expect(screen.getByRole('button', { name: /post an open request/i })).toBeEnabled()
  })

  it('creates nothing when the run is full, and says what to do next', async () => {
    server = installMockApi({ createQuest: () => ({ failStatus: 409, failCode: 'FULL' }) })
    const user = userEvent.setup()
    renderAsk()
    await fillBasics(user)
    await user.selectOptions(screen.getByLabelText(/send to a runner/i), 'r-1')

    await user.click(screen.getByRole('button', { name: /reserve a slot/i }))

    expect(await screen.findByText(/that run just filled up/i)).toBeInTheDocument()
    expect(screen.getByText(/nothing was created/i)).toBeInTheDocument()
    // Exactly one attempt was made. The UI never retries on its own.
    expect(server?.postsTo('/quests')).toHaveLength(1)
  })

  it('rejects an order-style reference before it is ever sent', async () => {
    server = installMockApi({})
    const user = userEvent.setup()
    renderAsk()
    await screen.findByRole('option', { name: /Main Gate/ })
    await user.selectOptions(screen.getByLabelText('Pickup location'), 'l-main')
    await user.type(screen.getByLabelText('Parcel label'), 'AMZN-9921')
    await user.click(screen.getByRole('checkbox', { name: /prepaid/i }))
    await user.click(screen.getByRole('checkbox', { name: /authorised/i }))

    expect(screen.getByRole('button', { name: /post an open request/i })).toBeDisabled()
    expect(await screen.findByText(/PKG- followed by/i)).toBeInTheDocument()
    expect(server?.postsTo('/quests')).toHaveLength(0)
  })

  it('keeps zero-slot locations visible in the chooser', async () => {
    server = installMockApi({})
    renderAsk()
    // The contract requires every enabled location, including one that is full.
    expect(await screen.findByRole('option', { name: /North Parcel Desk — 0 slots open/i })).toBeInTheDocument()
  })
})