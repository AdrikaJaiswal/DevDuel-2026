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

import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/errors'
import type { QuestSize, Run } from '../api/types'
import { Banner, Button, Checkbox, Field, Select, TextInput } from '../components/ui'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import { useNow } from '../state/useNow'
import type { Nav } from '../state/useNav'

export const PARCEL_REF_PATTERN = /^PKG-[A-Z0-9]{4,12}$/

export function Ask({ nav, initialRunId }: { nav: Nav; initialRunId?: string | undefined }) {
  const { api, user } = useSession()
  const { locations, loading: locationsLoading, byId, refresh: refreshLocations } = useLocations()
  const now = useNow()

  const [locationId, setLocationId] = useState('')
  const [runs, setRuns] = useState<Run[]>([])
  const [runsLoading, setRunsLoading] = useState(false)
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
    if (!locationId) {
      setRuns([])
      return
    }
    setRunsLoading(true)
    try {
      const next = await api.runsFor(locationId)
      setRuns(next)
      setRunsError(null)
      // The server decides availability. If the picked run is no longer there,
      // say so instead of quietly switching the user's intent.
      setRunId((current) =>
        current && next.some((run) => run.id === current) ? current : undefined,
      )
    } catch (cause) {
      setRuns([])
      setRunsError(
        cause instanceof ApiError ? cause.message : 'Could not load runs for that location.',
      )
    } finally {
      setRunsLoading(false)
    }
  }, [api, locationId])

  useEffect(() => {
    void loadRuns()
  }, [loadRuns])

  const normalizedRef = parcelRef.trim().toUpperCase()
  const refValid = PARCEL_REF_PATTERN.test(normalizedRef)
  const targetRun = runId ? runs.find((run) => run.id === runId) : undefined
  const canSubmit =
    Boolean(locationId) && refValid && prepaid && authorized && !busy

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
      nav.go({ name: 'quest', questId: quest.id })
    } catch (cause) {
      if (cause instanceof ApiError) {
        setError(cause.message)
        setFieldErrors(cause.fields)
        if (cause.code === 'FULL') {
          // Never silently create an open request in place of the targeted one.
          setFull(true)
          setRunId(undefined)
          void loadRuns()
          refreshLocations()
        }
        if (cause.code === 'EXPIRED' || cause.code === 'CODE_EXPIRED') {
          void loadRuns()
          refreshLocations()
        }
      } else {
        setError('That request was not created. Nothing was saved.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <Button variant="ghost" onClick={nav.back}>
          ← Back
        </Button>
        <span className="alias">{user?.alias}</span>
      </header>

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
              disabled={locationsLoading}
              onChange={(event) => {
                setLocationId(event.target.value)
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
                disabled={runsLoading}
                aria-describedby={hintId}
                onChange={(event) => setRunId(event.target.value || undefined)}
              >
                <option value="">Open request — any runner</option>
                {runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    {run.runner.alias} — {run.available} of {run.capacity} free
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}

        {runsError ? (
          <Banner tone="error" title="Runs did not load">
            {runsError}{' '}
            <Button variant="ghost" onClick={() => void loadRuns()}>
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
          checked={prepaid}
          onChange={setPrepaid}
        />
        <Checkbox
          label="I am authorised to hand this parcel over to a student courier."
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
          {busy
            ? 'Sending…'
            : targetRun
              ? 'Reserve a slot and request pickup'
              : 'Post an open request'}
        </Button>

        <p className="faint">
          Posted at {byId.get(locationId)?.name ?? 'the chosen location'}
          {targetRun ? ` on ${targetRun.runner.alias}'s route` : ''}. Changing a request means
          cancelling it and posting a new one — there is no edit.
        </p>
      </form>

      <p className="faint">Checked {new Date(now).toLocaleTimeString()}.</p>
    </div>
  )
}