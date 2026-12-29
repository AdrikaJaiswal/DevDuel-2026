/**
 * Request pickup (the requester journey).
 *
 * Replaces the prototype's snack requests, reward choices and free-text notes.
 * There is no cash-on-delivery, no phone number, no courier OTP, no email and no
 * notes field, because the contract does not accept them.
 *
 * An open request omits runId entirely — not null, not empty. Sending null would
 * be a different intent. A targeted request may come back HELD, and a hold is a
 * temporary reservation, not a runner accepting anything.
 */

import roleLogo from '../assets/pingr.svg'
import { useCallback, useRef, useState } from 'react'
import { ApiError } from '../api/errors'
import type { QuestSize, Run } from '../api/types'
import { Banner, Button, Checkbox, Field, Select, TextInput } from '../components/ui'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { usePolling } from '../state/usePolling'
import { useRetry } from '../state/useRetry'
import type { Nav } from '../state/useNav'

export const PARCEL_REF_PATTERN = /^PKG-[A-Z0-9]{4,12}$/

export function Ask({ nav, initialRunId }: { nav: Nav; initialRunId?: string | undefined }) {
  const { api, user } = useSession()
  const { locations, loading: locationsLoading, error: locationError, byId, refresh: refreshLocations } = useLocations()
  const retry = useRetry()

  const [locationId, setLocationId] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const currentLocation = useRef('')
  const [loadedFor, setLoadedFor] = useState('')
  const runsLoading = locationId !== loadedFor
  const [runsError, setRunsError] = useState<string | null>(null)
  const [runId, setRunId] = useState<string | undefined>(initialRunId)

  const [size, setSize] = useState<QuestSize>('SMALL')
  const [parcelRef, setParcelRef] = useState('')
  const [prepaid, setPrepaid] = useState(false)
  const [authorized, setAuthorized] = useState(false)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [full, setFull] = useState(false)

  const loadRuns = useCallback(async () => {
    try {
      const next = await api.runsFor(locationId)
      if (currentLocation.current !== locationId) return
      setRuns(next)
      setRunsError(null)
      setLoadedFor(locationId)
    } catch (cause) {
      if (currentLocation.current !== locationId) return
      setRunsError(cause instanceof ApiError ? cause.message : 'Could not load runs.')
      setLoadedFor(locationId)
      throw cause
    }
  }, [api, locationId])
  const polling = usePolling(loadRuns, {
    intervalMs: 5000, enabled: Boolean(locationId), resource: locationId,
  })

  const normalizedRef = parcelRef.trim().toUpperCase()
  const refValid = PARCEL_REF_PATTERN.test(normalizedRef)
  const targetRun = runId ? runs.find((run) => run.id === runId) : undefined
  const canSubmit =
    byId.has(locationId) && refValid && prepaid && authorized && !busy && polling.isOnline &&
    !retry.seconds && !runsLoading && (!runId || (Boolean(targetRun) && !runsError))

  const openDetails = nav.replace ?? nav.go
  const submit = async () => {
    if (!canSubmit) return
    setBusy(true)
    setError(null)
    setFieldErrors({})
    setFull(false)
    try {
      const quest = await api.createQuest({
        locationId,
        size,
        parcelRef: normalizedRef,
        prepaid: true,
        authorized: true,
        // Omitted for an open request. This is the whole difference between
        // the two intents.
        ...(runId ? { runId } : {}),
      })
      refreshLocations()
      openDetails({ name: 'quest', questId: quest.id })
    } catch (cause) {
      if (cause instanceof ApiError) {
        retry.record(cause)
        setError(cause.code === 'FULL' ? null : cause.message)
        setFieldErrors(cause.fields)
        if (cause.code === 'FULL') {
          // Never silently create an open request in place of the targeted one.
          setFull(true)
          setRunId(undefined)
        }
        if (cause.status === 409 || cause.status === 410) {
          await polling.refresh()
          refreshLocations()
        }
      } else {
        setError('Request unconfirmed. Check your parcels before retrying.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" disabled={busy} onClick={nav.back}>
          ← Back
        </Button>
        <span className="alias">{user?.alias}</span>
      </header>

      <img src={roleLogo} alt="PINGR" className="role-logo" />
      <h1>Request pickup</h1>

      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label="Pickup location">
          {({ inputId }) => (
            <Select
              id={inputId}
              value={locationId}
              disabled={locationsLoading || busy}
              onChange={(event) => {
                currentLocation.current = event.target.value
                setLocationId(event.target.value)
                setLoadedFor('')
                setRuns([])
                setRunsError(null)
                setFull(false)
                setError(null)
                setRunId(undefined)
              }}
            >
              <option value="">
                {locationsLoading ? 'Loading…' : 'Choose a location'}
              </option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name} — {location.openSlots} slot
                  {location.openSlots === 1 ? '' : 's'} open
                </option>
              ))}
            </Select>
          )}
        </Field>

        {locationId ? (
          <Field
            label="Send to a runner on a route"
            hint="Optional. Leaving this empty posts an open request for any runner."
          >
            {({ inputId, hintId }) => (
              <Select
                id={inputId}
                value={runId ?? ''}
                disabled={runsLoading || busy}
                aria-describedby={hintId}
                onChange={(event) => {
                  setFull(false)
                  setRunId(event.target.value || undefined)
                }}
              >
                <option value="">Open request — any runner</option>
                {runId && !targetRun && <option value={runId} disabled>Run unavailable</option>}
                {runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    {run.runner.alias} — {run.available} of {run.capacity} free
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}

        {locationError && <Banner tone="error" title={locationError} />}
        {runId && !targetRun && !runsLoading && (
          <Banner tone="warn" title="This run is no longer available">
            Choose another runner or select an open request.
          </Banner>
        )}
        {runsError ? (
          <Banner tone="error" title="Runs did not load">
            {runsError}{' '}
            <Button variant="ghost" onClick={polling.refresh}>
              Retry
            </Button>
          </Banner>
        ) : null}

        {targetRun ? (
          <Banner tone="info" title="This holds a slot, it does not assign a runner">
            PINGO reserves one slot for a short time. If nobody adds it in time the slot goes
            back to the open pool. {targetRun.runner.alias} still has to accept.
          </Banner>
        ) : null}

        {full ? (
          <Banner tone="warn" title="That run just filled up">
            Nothing was created. Pick another route above, or submit an open request instead.
          </Banner>
        ) : null}

        <Field label="Parcel size">
          {({ inputId }) => (
            <Select
              id={inputId}
              value={size}
              disabled={busy}
              onChange={(event) => setSize(event.target.value as QuestSize)}
            >
              <option value="SMALL">SMALL</option>
              <option value="MEDIUM">MEDIUM</option>
            </Select>
          )}
        </Field>

        <Field
          label="Parcel label"
          hint="A synthetic reference such as PKG-DEMO1. Never an order number."
          error={
            fieldErrors.parcelRef ??
            (parcelRef && !refValid
              ? 'Use the form PKG- followed by 4 to 12 letters or digits.'
              : null)
          }
        >
          {({ inputId, hintId, errorId }) => (
            <TextInput
              id={inputId}
              value={parcelRef}
              disabled={busy}
              inputMode="text"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="PKG-DEMO1"
              invalid={Boolean(fieldErrors.parcelRef) || (Boolean(parcelRef) && !refValid)}
              aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
              onChange={(event) => setParcelRef(event.target.value.toUpperCase())}
            />
          )}
        </Field>

        <hr className="rule" />

        <Checkbox
          label="This parcel is prepaid. PINGO never handles cash on delivery."
          disabled={busy}
          checked={prepaid}
          onChange={setPrepaid}
        />
        <Checkbox
          label="I am authorised to hand this parcel over to a student courier."
          disabled={busy}
          checked={authorized}
          onChange={setAuthorized}
        />

        {error ? (
          <p className="field__error" role="alert">
            <span aria-hidden="true">!</span>
            {error}
          </p>
        ) : null}

        <Button variant="primary" type="submit" block busy={busy} disabled={!canSubmit}>
          {retry.seconds ? `Retry in ${retry.seconds}s` : busy
            ? 'Sending…'
            : targetRun
              ? 'Reserve a slot and request pickup'
              : 'Post an open request'}
        </Button>

        <p className="faint">
          Pickup at {byId.get(locationId)?.name ?? 'the chosen location'}
          {targetRun ? ` on ${targetRun.runner.alias}'s route` : ''}. Changing a request means
          cancelling it and posting a new one — there is no edit.
        </p>
      </form>


    </div>
  )
}