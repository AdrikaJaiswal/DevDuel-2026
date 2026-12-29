/**
 * New run (the runner journey, first half).
 *
 * Location, capacity 1 to 5, duration 5, 10 or 15 minutes. Those are the only
 * values the contract accepts, so the control offers exactly those and nothing
 * else.
 */

import { useState } from 'react'
import { ApiError } from '../api/errors'
import { Banner, Button, Field, Select } from '../components/ui'
import { useLocations } from '../state/LocationsContext'
import { useSession } from '../state/SessionContext'
import type { Nav } from '../state/useNav'

const CAPACITY = [1, 2, 3, 4, 5] as const
const DURATIONS = [5, 10, 15] as const

export function NewRun({ nav }: { nav: Nav }) {
  const { api, user } = useSession()
  const { locations, loading, refresh: refreshLocations } = useLocations()

  const [locationId, setLocationId] = useState('')
  const [capacity, setCapacity] = useState<number>(1)
  const [durationMinutes, setDurationMinutes] = useState<number>(10)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selected = locations.find((location) => location.id === locationId)

  const submit = async () => {
    if (!locationId) {
      setError('Choose a pickup location.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const run = await api.createRun({
        locationId,
        capacity,
        durationMinutes: durationMinutes as 5 | 10 | 15,
      })
      refreshLocations()
      nav.go({ name: 'run', runId: run.id })
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'The run was not created. Nothing was saved.',
      )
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

      <h1>Collect for others</h1>

      <p className="muted">
        Open a slot on a route you are already taking. Parcels can be added until the run
        fills or its time is up.
      </p>

      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label="Pickup location"
          hint={
            selected
              ? `${selected.openRuns} open run${selected.openRuns === 1 ? '' : 's'}, ${selected.openSlots} slot${selected.openSlots === 1 ? '' : 's'} free`
              : undefined
          }
        >
          {({ inputId, hintId }) => (
            <Select
              id={inputId}
              value={locationId}
              disabled={loading}
              aria-describedby={hintId}
              onChange={(event) => setLocationId(event.target.value)}
            >
              <option value="">{loading ? 'Loading…' : 'Choose a location'}</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </Select>
          )}
        </Field>

        {selected && selected.openSlots === 0 ? (
          <Banner tone="warn" title="This location is full right now">
            You can still open a run. Nobody can add to it until a slot frees up.
          </Banner>
        ) : null}

        <Field label="How many parcels can you carry?">
          {({ inputId }) => (
            <Select
              id={inputId}
              value={capacity}
              onChange={(event) => setCapacity(Number(event.target.value))}
            >
              {CAPACITY.map((value) => (
                <option key={value} value={value}>
                  {value} parcel{value === 1 ? '' : 's'}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="How long will the run stay open?">
          {({ inputId }) => (
            <Select
              id={inputId}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
            >
              {DURATIONS.map((value) => (
                <option key={value} value={value}>
                  {value} minutes
                </option>
              ))}
            </Select>
          )}
        </Field>

        {error ? (
          <p className="field__error" role="alert">
            <span aria-hidden="true">!</span>
            {error}
          </p>
        ) : null}

        <Button variant="primary" type="submit" block busy={busy} disabled={!locationId}>
          {busy ? 'Opening…' : 'Open this run'}
        </Button>
      </form>
    </div>
  )
}