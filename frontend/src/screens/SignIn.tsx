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

import { useState } from 'react'
import { ApiError } from '../api/errors'
import { Button, Field, TextInput } from '../components/ui'
import { useSession } from '../state/SessionContext'

export function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const { login } = useSession()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const submit = async () => {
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
        setError(cause.message)
        setFieldErrors(cause.fields)
      } else {
        setError('Sign-in did not complete. Nothing was saved.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <span className="logo">P!NGO</span>
      </header>

      <h1>Sign in</h1>

      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label="Username"
          error={fieldErrors.username}
          hint="One of the seeded demo students."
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

        <Button variant="primary" type="submit" block busy={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="faint">
        Demo accounts: requester_1, requester_2, runner_1, runner_2. Passwords are in the
        team&apos;s private file, never in this app. Either role is available to every
        account — switching views never changes who you are signed in as.
      </p>
    </div>
  )
}