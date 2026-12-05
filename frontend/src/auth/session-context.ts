import { createContext, useContext } from 'react'

import type { User } from '../api/types.ts'

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous'

/** Why the user is signed out, so the login page can explain it. */
export type SignOutReason = 'expired' | 'signed_out'

export interface SessionValue {
  status: SessionStatus
  user: User | null
  reason: SignOutReason | null
  /** Sign in; rejects with an ApiError (e.g. `unauthorized` for a wrong password). */
  signIn: (email: string, password: string) => Promise<User>
  signOut: () => void
}

export const SessionContext = createContext<SessionValue | null>(null)

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (value === null) {
    throw new Error('useSession must be used within a SessionProvider')
  }
  return value
}

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  analyst: 'Analyst',
  viewer: 'Viewer',
}
