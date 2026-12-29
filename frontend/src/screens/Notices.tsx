/**
 * Notices.
 *
 * Comms is not integrated: the backend has no Notice migration yet and the core
 * owner's instruction is to keep chat and notifications unavailable in the UI
 * even when canChat signals eligibility.
 *
 * So this screen says unavailable. It does not render a placeholder
 * conversation, and it does not present an unread count as if it were real —
 * a single loaded page must never be shown as a global total.
 */

import { Button } from '../components/ui'
import type { Nav } from '../state/useNav'

export function Notices({ nav }: { nav: Nav }) {
  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>
          ← Back
        </Button>
      </header>

      <h1>Notices</h1>

      <div className="panel">
        <p className="muted">Not connected yet.</p>
        <p className="muted">
          When notices arrive they will belong to whichever account you are signed in as. If
          a notice points at a parcel you can no longer see, it will show as a generic
          message rather than leaking someone else&apos;s details.
        </p>
        <p className="faint">
          Nothing has been sent to you. No unread count is shown because there is nothing to
          count.
        </p>
      </div>
    </div>
  )
}