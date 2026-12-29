/**
 * Sign-in.
 *
 * Username and password only. The prototype's name, phone, student email and
 * registration fields are gone: the seeded demo students are the only accounts,
 * and a phone number has no place in this flow.
 *
 * A failed login is a wrong username or password. It is not an expired session,
 * so it never clears app state — it just shows the message and lets the user
 * try again.
 */

import { Starfield } from '../components/Starfield'
import pingo from '../assets/pingo.svg'
import { useState } from 'react'
import { ApiError } from '../api/errors'
import { Button, Field, TextInput } from '../components/ui'
import { useRetry } from '../state/useRetry'
import { useOnline } from '../state/usePolling'
import { useSession } from '../state/SessionContext'

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const { login, expired } = useSession()
  const online = useOnline()
  const retry = useRetry()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const submit = async () => {
    if (!online || busy || retry.seconds) return
    if (!username.trim() || !password) {
      setError('Enter both a username and a password.')
      return
    }
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      await login(username.trim(), password)
      onSignedIn()
    } catch (cause) {
      if (cause instanceof ApiError) {
        retry.record(cause)
        setError(cause.message)
        setFieldErrors(cause.fields)
      } else {
        setError('Sign-in could not be confirmed.')
      }
    } finally {
      setPassword('')
      setBusy(false)
    }
  }

  return (
    <div className="app signin">
      <Starfield />
      <img className="wordmark" src={pingo} alt="PINGO" />

      <h1>Sign in</h1>
      {expired && <p role="alert">Your session ended. Sign in to continue.</p>}

      <form
        className="stack terminal"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label="Username"
          error={fieldErrors.username}
          hint="Enter your demo username."
        >
          {({ inputId, hintId, errorId }) => (
            <TextInput
              id={inputId}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              invalid={Boolean(fieldErrors.username)}
              aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
              onChange={(event) => setUsername(event.target.value)}
            />
          )}
        </Field>

        <Field label="Password" error={fieldErrors.password}>
          {({ inputId, errorId }) => (
            <TextInput
              id={inputId}
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              invalid={Boolean(fieldErrors.password)}
              aria-describedby={errorId}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
        </Field>

        {error ? (
          <p className="field__error" role="alert">
            <span aria-hidden="true">!</span>
            {error}
          </p>
        ) : null}

        {!online && <p role="alert">Offline. Reconnect to sign in.</p>}
        <Button variant="primary" type="submit" block busy={busy} disabled={!online || !!retry.seconds}>
          {retry.seconds ? `Retry in ${retry.seconds}s` : busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="faint">
        Use your demo account. You can request or collect parcels with the same login.
      </p>
    </div>
  )
}