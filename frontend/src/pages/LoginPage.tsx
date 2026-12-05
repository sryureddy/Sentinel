import { useState, type SyntheticEvent } from 'react'
import { Navigate, useLocation } from 'react-router'

import { isApiError, type ApiError } from '../api/errors.ts'
import { safeRedirect, type LoginLocationState } from '../auth/redirect.ts'
import { useSession } from '../auth/session-context.ts'
import { inputClass, primaryButtonClass } from '../components/styles.ts'

interface FieldErrors {
  email?: string
  password?: string
}

function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {}
  const trimmed = email.trim()
  if (trimmed === '') errors.email = 'Enter your email address.'
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed))
    errors.email = 'Enter a valid email address.'
  if (password === '') errors.password = 'Enter your password.'
  return errors
}

const NOTICES: Record<NonNullable<LoginLocationState['reason']>, string> = {
  expired: 'Your session has expired. Please sign in again.',
  signed_out: 'You have been signed out.',
}

export function LoginPage() {
  const session = useSession()
  const location = useLocation()
  const state = (location.state ?? {}) as LoginLocationState
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [error, setError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (session.status === 'authenticated') {
    return <Navigate to={safeRedirect(state.from)} replace />
  }

  async function submit(event: SyntheticEvent) {
    event.preventDefault()
    const errors = validate(email, password)
    setFieldErrors(errors)
    setError(null)
    if (errors.email !== undefined || errors.password !== undefined) return

    setSubmitting(true)
    try {
      await session.signIn(email.trim(), password)
      // The session update re-renders this page into a redirect.
    } catch (caught) {
      setError(isApiError(caught) ? caught : null)
      setPassword('')
      setSubmitting(false)
    }
  }

  const notice = state.reason ? NOTICES[state.reason] : null
  const emailError = fieldErrors.email ?? error?.fieldError('email')
  const passwordError = fieldErrors.password ?? error?.fieldError('password')
  const formError = error?.fieldErrors.length === 0 ? error.message : null

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Sign in to Sentinel</h1>
      {notice !== null && (
        <p role="status" className="mt-3 rounded-md bg-accent-soft px-3 py-2 text-sm text-fg">
          {notice}
        </p>
      )}

      <form noValidate onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
            }}
            aria-invalid={emailError !== undefined}
            aria-describedby={emailError !== undefined ? 'login-email-error' : undefined}
            className={inputClass}
          />
          {emailError !== undefined && (
            <p id="login-email-error" className="text-sm text-danger">
              {emailError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
            aria-invalid={passwordError !== undefined}
            aria-describedby={passwordError !== undefined ? 'login-password-error' : undefined}
            className={inputClass}
          />
          {passwordError !== undefined && (
            <p id="login-password-error" className="text-sm text-danger">
              {passwordError}
            </p>
          )}
        </div>

        {formError !== null && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            {formError}
          </p>
        )}

        <button type="submit" disabled={submitting} className={`${primaryButtonClass} w-full`}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </>
  )
}
