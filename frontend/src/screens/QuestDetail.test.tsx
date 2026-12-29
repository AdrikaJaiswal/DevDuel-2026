/**
 * Physical handover.
 *
 * The code is the one secret in this app. These tests exist because each rule
 * below would otherwise fail silently: a code issued on mount, a leading zero
 * dropped by a numeric parse, or a secret ending up in storage where a screenshot
 * or a browser history entry could expose it.
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { LocationsProvider } from '../state/LocationsContext'
import { SessionProvider } from '../state/SessionContext'
import type { Nav } from '../state/useNav'
import { installMockApi, quest, DEMO_USER, type MockServer } from '../test/mockApi'
import { QuestDetail } from './QuestDetail'

const RUNNER = { id: 'u-runner', alias: 'runner_1' }

function navFor(): Nav {
  return {
    view: { name: 'quest', questId: 'q-1' },
    go: () => undefined,
    back: () => undefined,
    canGoBack: false,
  }
}

function renderDetail() {
  return render(
    <SessionProvider>
      <LocationsProvider>
        <QuestDetail nav={navFor()} questId="q-1" />
      </LocationsProvider>
    </SessionProvider>,
  )
}

let server: MockServer | null = null

afterEach(() => {
  server?.restore()
  server = null
})

describe('requester issues the code', () => {
  it('does not issue a code on mount, and waits for the tap', async () => {
    server = installMockApi({
      session: { user: DEMO_USER, csrfToken: 'csrf-test' },
      detail: quest({ status: 'COLLECTED', assignmentId: 'a-1', runner: RUNNER }),
    })
    renderDetail()

    await screen.findByText(/check the parcel in person/i)
    // Give any stray poll a chance to fire before asserting nothing did.
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(server?.postsTo('/quests/q-1/code')).toHaveLength(0)
    expect(screen.queryByText('004512')).not.toBeInTheDocument()
  })

  it('displays all six digits, leading zeros intact', async () => {
    server = installMockApi({
      session: { user: DEMO_USER, csrfToken: 'csrf-test' },
      detail: quest({ status: 'COLLECTED', assignmentId: 'a-1', runner: RUNNER }),
    })
    const user = userEvent.setup()
    renderDetail()

    await user.click(await screen.findByRole('button', { name: /generate handover code/i }))

    // 004512 as a number would be 4512. The display must not lose the zeros.
    expect(await screen.findByText('004512')).toBeInTheDocument()
    expect(screen.queryByText('4512')).not.toBeInTheDocument()
  })

  it('keeps the code out of the URL and out of every storage area', async () => {
    server = installMockApi({
      session: { user: DEMO_USER, csrfToken: 'csrf-test' },
      detail: quest({ status: 'COLLECTED', assignmentId: 'a-1', runner: RUNNER }),
    })
    const user = userEvent.setup()
    renderDetail()

    await user.click(await screen.findByRole('button', { name: /generate handover code/i }))
    await screen.findByText('004512')

    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
    for (const store of [window.localStorage, window.sessionStorage]) {
      const dumped = Object.entries(store)
        .concat(
          Array.from({ length: store.length }, (_, i) => {
            const key = store.key(i)
            return key === null ? ['', ''] : [key, store.getItem(key) ?? '']
          }),
        )
        .filter(([, value]) => value.includes('004512'))
      expect(dumped).toHaveLength(0)
    }
  })
})

describe('runner verifies the code', () => {
  it('sends six characters as a string, never a number', async () => {
    server = installMockApi({
      session: { user: RUNNER, csrfToken: 'csrf-test' },
      detail: quest({
        status: 'COLLECTED',
        assignmentId: 'a-1',
        runner: RUNNER,
        requester: { id: 'u-other', alias: 'someone' },
      }),
    })
    const user = userEvent.setup()
    renderDetail()

    const input = await screen.findByLabelText('Handover code')
    await user.type(input, '004512')
    expect(input).toHaveValue('004512')
    // Leading zeros survive typing.
    expect(input).toHaveAttribute('inputmode', 'numeric')
    expect(input).toHaveAttribute('maxlength', '6')

    await user.click(screen.getByRole('button', { name: /verify handover/i }))

    await waitFor(() => expect(server?.postsTo('/quests/q-1/verify')).toHaveLength(1))
    const body = server?.postsTo('/quests/q-1/verify')[0] as Record<string, unknown>
    expect(body.code).toBe('004512')
    expect(typeof body.code).toBe('string')
    expect(body.assignmentId).toBe('a-1')
  })

  it('refuses to verify until six digits are present', async () => {
    server = installMockApi({
      session: { user: RUNNER, csrfToken: 'csrf-test' },
      detail: quest({
        status: 'COLLECTED',
        assignmentId: 'a-1',
        runner: RUNNER,
        requester: { id: 'u-other', alias: 'someone' },
      }),
    })
    const user = userEvent.setup()
    renderDetail()

    const input = await screen.findByLabelText('Handover code')
    await user.type(input, '045')
    expect(screen.getByRole('button', { name: /verify handover/i })).toBeDisabled()
    expect(server?.postsTo('/quests/q-1/verify')).toHaveLength(0)
  })
})
describe('receipt protection during polling', () => {
  it.each(['disputed', 'completed', 'reassigned'])('clears the displayed code when %s', async (change) => {
    const detail = quest({ status: 'COLLECTED', assignmentId: 'a-1', runner: RUNNER })
    server = installMockApi({ detail })
    renderDetail()
    await userEvent.click(await screen.findByRole('button', { name: /generate handover code/i }))
    await screen.findByText(/^\d{6}$/)
    if (change === 'disputed') detail.onHold = true
    if (change === 'completed') detail.status = 'COMPLETED'
    if (change === 'reassigned') detail.assignmentId = 'a-2'
    window.dispatchEvent(new Event('focus'))
    await waitFor(() => expect(screen.queryByText(/^\d{6}$/)).not.toBeInTheDocument())
    expect(server.postsTo('/quests/q-1/code')).toHaveLength(1)
    if (change === 'disputed') expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })
})
