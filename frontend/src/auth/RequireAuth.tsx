import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'

import { LoadingState } from '../components/LoadingState.tsx'
import type { LoginLocationState } from './redirect.ts'
import { useSession } from './session-context.ts'

/** Renders its children only for a signed-in user; otherwise redirects to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, reason } = useSession()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label="Checking your session…" />
      </div>
    )
  }

  if (status === 'anonymous') {
    const state: LoginLocationState = {
      // After an explicit sign-out, start fresh at the dashboard next time.
      from: reason === 'signed_out' ? undefined : `${location.pathname}${location.search}`,
      reason: reason ?? undefined,
    }
    return <Navigate to="/login" replace state={state} />
  }

  return children
}
