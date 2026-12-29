/**
 * Quest detail and physical handover.
 *
 * The CALL button, the private contact numbers, the static code and the order
 * details from the prototype are all gone. What is left is role-specific
 * action, the code exchange, and reporting.
 *
 * The code rules are the strictest thing in this app:
 *   - it is issued only when the requester taps Generate, at the actual exchange
 *   - it is never issued on mount, on refresh or from a poll
 *   - it lives in component state and nothing else: no URL, no storage, no log
 *   - it is cleared on exit, expiry, reassignment, hold, logout and completion
 *   - six digits are kept as a string, leading zeros included, and never parsed
 *
 * A hold overrides everything. The code and chat are cleared the moment
 * onHold arrives, and no conflicting write is offered.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/errors'
import type { Detail, ReportReason } from '../api/types'
import avatar from '../assets/avatar.svg'
import { Chat } from '../components/Chat'
import { useRetry } from '../state/useRetry'
import { QuestCard } from '../components/QuestCard'
import {
  Banner,
  Button,
  ConfirmSheet,
  Field,
  LiveRegion,
  Spinner,
  TextInput,
} from '../components/ui'
import { formatCountdown, secondsUntil, serverNow } from '../state/serverClock'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import { usePolling } from '../state/usePolling'
import type { Nav } from '../state/useNav'

/** The contract fixes the reissue cooldown at 30 seconds. */
const REISSUE_COOLDOWN_MS = 30_000

const REPORT_REASONS: { id: ReportReason; label: string; detail: string }[] = [
  { id: 'UNRESPONSIVE', label: 'Unresponsive', detail: 'Nobody is answering about this parcel.' },
  { id: 'UNSAFE', label: 'Unsafe', detail: 'Something about this handover feels wrong.' },
  { id: 'WRONG_PARCEL', label: 'Wrong parcel', detail: 'This is not the parcel that was agreed.' },
]

type Sheet =
  | { kind: 'confirmCollect' }
  | { kind: 'confirmCancel' }
  | { kind: 'report'; reason: ReportReason }
  | null

export function QuestDetail({ nav, questId }: { nav: Nav; questId: string }) {
  const { api, user, logout } = useSession()
  const { byId, refresh: refreshLocations } = useLocations()
  const now = useNow()

  const [detail, setDetail] = useState<Detail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<Sheet>(null)

  // Handover code. Component state only, and cleared by every effect below.
  const [code, setCode] = useState<{ value: string; expiresAt: string } | null>(null)
  const [issuedAt, setIssuedAt] = useState<number | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)
  const retry = useRetry()
  const [entry, setEntry] = useState('')
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const lastAssignment = useRef<string | null>(null)

  const load = useCallback(async () => {
    try {
      const next = await api.questDetail(questId)
      setDetail(next)
      setError(null)
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 403 || cause.status === 404)) {
        setDetail(null)
        setError('This parcel is missing or you can no longer see it.')
      } else {
        setError('Could not refresh this parcel. Check your connection and try again.')
      }
      throw cause
    } finally {
      setLoading(false)
    }
  }, [api, questId])

  const polling = usePolling(load, { intervalMs: 5000 })
  const blocked = !polling.isOnline || !!error || busy
  const quest = detail?.quest ?? null
  const isRequester = Boolean(quest && user && quest.requester.id === user.id)
  const isRunner = Boolean(quest && user && quest.runner?.id === user.id)
  const onHold = quest?.onHold ?? false

  // Losing assignment access invalidates both sides of the exchange.
  useEffect(() => {
    if (!user || onHold || quest?.status !== 'COLLECTED' || lastAssignment.current !== quest.assignmentId) {
      setCode(null)
      setEntry('')
      setVerifyError(null)
      setCodeError(null)
      setIssuedAt(null)
    }
    lastAssignment.current = quest?.assignmentId ?? null
  }, [quest, onHold, user])

  useEffect(() => { setSheet(null) }, [quest?.status, quest?.assignmentId, onHold])

  // Expiry clears it too. Zero never means "still fine".
  useEffect(() => {
    if (code && secondsUntil(code.expiresAt, now) === 0) {
      setCode(null)
      setCodeError('That code expired. Generate a new one at the handover.')
    }
  }, [code, now])

  const afterMutation = () => {
    refreshLocations()
    return polling.refresh()
  }

  const generate = async () => {
    setBusy(true)
    setCodeError(null)
    try {
      const issued = await api.requestCode(questId)
      // Six characters, exactly as returned. Leading zeros are significant.
      setCode({ value: issued.code, expiresAt: issued.expiresAt })
      setIssuedAt(serverNow())
      setEntry('')
      setVerifyError(null)
      setAnnouncement('Handover code shown. Read the six digits to the runner.')
      await afterMutation()
    } catch (cause) {
      retry.record(cause)
      if (!(cause instanceof ApiError) || cause.unconfirmed || cause.code === 'ON_HOLD') setCode(null)
      if (cause instanceof ApiError && cause.code === 'CODE_ALREADY_ISSUED') {
        setCodeError(
          'A code was already issued and its value cannot be recovered. Wait for the ' +
            'cooldown, then generate again.',
        )
        setCode(null)
        setIssuedAt(serverNow())
      } else {
        setCodeError(
          cause instanceof ApiError
            ? `${cause.message}${cause.retryAfterSeconds ? ` Try again in ${cause.retryAfterSeconds}s.` : ''}`
            : 'Code issuance unconfirmed.',
        )
      }
      await afterMutation()
    } finally {
      setBusy(false)
    }
  }

  const verify = async () => {
    if (!quest?.assignmentId) return
    // A string, never a number. Leading zeros would otherwise vanish.
    if (!/^\d{6}$/.test(entry)) {
      setVerifyError('Enter the six digits exactly as shown.')
      return
    }
    setBusy(true)
    setVerifyError(null)
    try {
      await api.verify(questId, { assignmentId: quest.assignmentId, code: entry })
      setCode(null)
      setEntry('')
      setAnnouncement('Handover confirmed. The parcel is completed.')
      setNotice('Handed over. Both of you see this as completed after a refresh.')
      await afterMutation()
    } catch (cause) {
      if (cause instanceof ApiError) {
        setVerifyError(
          `${cause.message}${cause.retryAfterSeconds ? ` Try again in ${cause.retryAfterSeconds}s.` : ''}`,
        )
        retry.record(cause)
        if (cause.definitive) setEntry('')
        if (cause.code === 'ON_HOLD') setCode(null)
      } else {
        setVerifyError('That check did not complete. Nothing was confirmed.')
      }
      await afterMutation()
    } finally {
      setBusy(false)
    }
  }

  const collect = async () => {
    if (!quest?.assignmentId) return
    setBusy(true)
    try {
      await api.collect(questId, { assignmentId: quest.assignmentId, authorized: true })
      setNotice('Collection confirmed. Ask the requester for their code at handover.')
      setSheet(null)
      await afterMutation()
    } catch (cause) {
      setNotice(cause instanceof ApiError ? cause.message : 'Collection was not recorded.')
      setSheet(null)
      await afterMutation()
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    setBusy(true)
    try {
      await api.cancel(questId)
      setNotice('Cancelled.')
      setSheet(null)
      await afterMutation()
    } catch (cause) {
      setNotice(cause instanceof ApiError ? cause.message : 'Cancellation did not apply.')
      setSheet(null)
      await afterMutation()
    } finally {
      setBusy(false)
    }
  }

  const submitReport = async (reason: ReportReason) => {
    setBusy(true)
    try {
      // The exact enum, submitted once.
      await api.report(questId, { reason })
      setCode(null)
      setEntry('')
      setNotice('Report submitted. A staff operator will review it.')
      setSheet(null)
      await afterMutation()
    } catch (cause) {
      setNotice(
        cause instanceof ApiError ? cause.message : 'The report was not submitted.',
      )
      setSheet(null)
      await afterMutation()
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="app">
        <Spinner label="Loading parcel" />
      </div>
    )
  }

  if (!detail || !quest) {
    return (
      <div className="app">
        <header className="app__header">
          <Button variant="ghost" onClick={nav.back}>
            ← Back
          </Button>
        </header>
        <Banner tone="error" title="Parcel unavailable">
          {error || 'This parcel is unavailable.'}
          <Button variant="ghost" onClick={polling.refresh}>Retry</Button>
          <Button variant="ghost" onClick={nav.back}>
            Go back
          </Button>
        </Banner>
      </div>
    )
  }

  const locationName = byId.get(quest.locationId)?.name ?? 'Pickup location'
  const canReport =
    ['ACCEPTED', 'COLLECTED', 'COMPLETED'].includes(quest.status) && !onHold
  const cooldownLeft =
    issuedAt === null ? 0 : Math.max(0, Math.ceil((issuedAt + REISSUE_COOLDOWN_MS - now) / 1000))
  const canReissue = cooldownLeft === 0 && !retry.seconds
  const chatEligible = detail.canChat && !onHold && ['ACCEPTED', 'COLLECTED'].includes(quest.status)

  return (
    <div className="app">
      <LiveRegion message={announcement} />

      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>
          ← Back
        </Button>
        <span className="alias">{user?.alias}</span>
      </header>

      <h1>Parcel details</h1>

      {quest.runner && (
        <div className="profile">
          <img className="avatar" src={avatar} alt="" />
          <span>{isRequester ? quest.runner.alias : quest.requester.alias}</span>
        </div>
      )}
      <QuestCard
        quest={quest}
        locationName={locationName}
        now={now}
        perspective={isRequester ? 'requester' : 'runner'}
      />

      {notice ? (
        <Banner tone="info" title="Parcel activity">
          {notice}
        </Banner>
      ) : null}

      {error ? (
        <Banner tone="error" title="Refresh problem">
          {error}{' '}
          <Button variant="ghost" onClick={polling.refresh}>
            Retry
          </Button>
        </Banner>
      ) : null}

      {/* The label is only ever rendered from a non-null authorized Detail. */}
      {detail.parcelRef ? (
        <section className="panel">
          <h3>Parcel label</h3>
          <p className="mono">{detail.parcelRef}</p>
        </section>
      ) : null}

      {/* --- requester actions --- */}
      {isRequester && !onHold && ['PENDING', 'HELD', 'COLLECTED'].includes(quest.status) ? (
        <section className="stack">
          <h2>What you can do</h2>

          {quest.status === 'PENDING' || quest.status === 'HELD' ? (
            <Button variant="danger" disabled={blocked} onClick={() => setSheet({ kind: 'confirmCancel' })}>
              Cancel request
            </Button>
          ) : null}

          {quest.status === 'COLLECTED' ? (
            <>
              <p className="muted">
                Check the parcel in person, then show the runner the code. Nothing is issued
                until you tap this.
              </p>
              {code ? (
                <div className="panel">
                  <h3>Show this to the runner</h3>
                  <p className="input input--code mono" style={{ margin: 0 }}>
                    {code.value}
                  </p>
                  <p className="muted">
                    Expires in {formatCountdown(secondsUntil(code.expiresAt, now))}. All six
                    digits count, including any leading zeros.
                  </p>
                </div>
              ) : null}

              {codeError ? (
                <Banner tone="warn" title="No new code yet">
                  {codeError}
                </Banner>
              ) : null}

              <Button
                variant="primary"
                busy={busy}
                disabled={blocked || !canReissue}
                onClick={() => void generate()}
              >
                {!canReissue
                  ? `New code in ${formatCountdown(Math.max(cooldownLeft, retry.seconds))}`
                  : code ? 'Generate a new code' : 'Generate handover code'}
              </Button>
              <p className="faint">
                Generating again replaces the old code. A lost code cannot be recovered, only
                reissued.
              </p>
            </>
          ) : null}
        </section>
      ) : null}

      {/* --- runner actions --- */}
      {isRunner && !onHold && ['ACCEPTED', 'COLLECTED'].includes(quest.status) ? (
        <section className="stack">
          <h2>What you can do</h2>

          {quest.status === 'ACCEPTED' && quest.assignmentId ? (
            <>
              <p className="muted">
                Only confirm this once you have physically collected the parcel and are
                authorised to carry it.
              </p>
              <Button variant="primary" disabled={blocked} onClick={() => setSheet({ kind: 'confirmCollect' })}>
                Confirm collection
              </Button>
            </>
          ) : null}

          {quest.status === 'COLLECTED' && quest.assignmentId ? (
            <>
              <p className="muted">
                Ask the requester to show the code, then type the six digits.
              </p>
              <Field
                label="Handover code"
                error={verifyError}
                hint="Six digits. Enter them as shown, including leading zeros."
              >
                {({ inputId, hintId, errorId }) => (
                  <TextInput
                    id={inputId}
                    code
                    value={entry}
                    inputMode="numeric"
                    autoComplete="off"
                    disabled={busy}
                    maxLength={6}
                    placeholder="••••••"
                    invalid={Boolean(verifyError)}
                    aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
                    onChange={(event) =>
                      setEntry(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                  />
                )}
              </Field>
              <Button variant="primary" busy={busy} disabled={blocked || !!retry.seconds || entry.length !== 6} onClick={() => void verify()}>
                {retry.seconds ? `Retry in ${retry.seconds}s` : 'Verify handover'}
              </Button>
            </>
          ) : null}
        </section>
      ) : null}

      {quest.status === 'ACCEPTED' && isRequester && !onHold ? (
        <Button variant="danger" disabled={blocked} onClick={() => setSheet({ kind: 'confirmCancel' })}>
          Cancel before collection
        </Button>
      ) : null}

      <hr className="rule" />

      {/* --- chat --- */}
      <section className="stack">
        <h2>Chat</h2>
        {chatEligible && quest.assignmentId ? (
          <Chat key={quest.assignmentId} questId={questId} assignmentId={quest.assignmentId}
            onClosed={polling.refresh} />
        ) : (
          <p className="muted">
            {quest.status === 'PENDING' || quest.status === 'HELD'
              ? 'Chat opens after a runner accepts.'
              : 'Chat is closed.'}
          </p>
        )}
      </section>

      <hr className="rule" />

      {/* --- report --- */}
      <section className="stack">
        <h2>Report a problem</h2>
        {canReport ? (
          <div className="stack stack--tight">
            {REPORT_REASONS.map((reason) => (
              <Button
                key={reason.id}
                variant="danger"
                disabled={blocked} onClick={() => setSheet({ kind: 'report', reason: reason.id })}
              >
                {reason.label}
              </Button>
            ))}
          </div>
        ) : (
          <p className="muted">
            {onHold
              ? 'A staff member is reviewing this parcel.'
              : 'Reporting opens once a runner is assigned.'}
          </p>
        )}
      </section>

      <section className="stack">
        <Button variant="ghost" disabled={!polling.isOnline || busy} onClick={() => void logout()}>
          Log out
        </Button>
      </section>

      {/* Each sheet names the consequence of the one action behind it. Nothing
          destructive happens without one. */}
      <ConfirmSheet
        open={sheet?.kind === 'confirmCollect'}
        title="Confirm you collected this"
        consequence="You are confirming you physically picked this parcel up and are authorised to carry it. From now on you are responsible for handing it over."
        confirmLabel="I collected it"
        cancelLabel="Not yet"
        busy={busy}
        disabled={blocked}
        onConfirm={() => void collect()}
        onCancel={() => setSheet(null)}
      />

      <ConfirmSheet
        open={sheet?.kind === 'confirmCancel'}
        title="Cancel this request"
        consequence="The runner you assigned is released and their slot comes back. Anything already collected cannot be cancelled — you would report the problem instead."
        confirmLabel="Cancel request"
        busy={busy}
        disabled={blocked}
        onConfirm={() => void cancel()}
        onCancel={() => setSheet(null)}
      />

      {REPORT_REASONS.map((reason) => (
        <ConfirmSheet
          key={reason.id}
          open={sheet?.kind === 'report' && sheet.reason === reason.id}
          title={`Report: ${reason.label}`}
          consequence={
            <>
              {reason.detail}
              <p className="faint">
                This opens a review with a staff operator. It does not change the parcel's
                status and does not mean it was delivered.
              </p>
            </>
          }
          confirmLabel="Send this report"
          cancelLabel="Back"
          busy={busy}
          disabled={blocked}
          onConfirm={() => void submitReport(reason.id)}
          onCancel={() => setSheet(null)}
        />
      ))}
    </div>
  )
}
