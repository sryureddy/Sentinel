import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
  setUnauthorizedHandler,
} from '../api/auth.ts'
import { api, unwrap } from '../api/client.ts'
import { fetchCurrentUser } from '../api/queries.ts'
import type { User } from '../api/types.ts'
import {
  SessionContext,
  type SessionStatus,
  type SessionValue,
  type SignOutReason,
} from './session-context.ts'

interface SessionState {
  status: SessionStatus
  user: User | null
  reason: SignOutReason | null
  /** Epoch ms when the access token expires, if known. */
  expiresAt: number | null
}

const ANONYMOUS: SessionState = { status: 'anonymous', user: null, reason: null, expiresAt: null }

interface SessionProviderProps {
  children: ReactNode
  /** Start signed in as this user (tests). The access token must already be set. */
  initialUser?: User | null
}

/**
 * Holds the signed-in user. The access token itself lives only in memory (src/api/auth.ts),
 * so a page reload signs the user out; nothing is written to localStorage.
 */
export function SessionProvider({ children, initialUser = null }: SessionProviderProps) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<SessionState>(() => {
    if (initialUser !== null) {
      return { status: 'authenticated', user: initialUser, reason: null, expiresAt: null }
    }
    // A token without a user (e.g. set before mount) is checked against /auth/me.
    return getAccessToken() === null ? ANONYMOUS : { ...ANONYMOUS, status: 'loading' }
  })

  const endSession = useCallback(
    (reason: SignOutReason) => {
      clearAccessToken()
      // Drop all cached data so the next user never sees the previous user's results.
      queryClient.clear()
      setState({ ...ANONYMOUS, reason })
    },
    [queryClient],
  )

  // Every 401 from the API (expired or revoked token) ends the session.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      endSession('expired')
    })
    return () => {
      setUnauthorizedHandler(null)
    }
  }, [endSession])

  // Restore a session from an existing token.
  useEffect(() => {
    if (state.status !== 'loading') return
    const controller = new AbortController()
    fetchCurrentUser(controller.signal).then(
      (user) => {
        setState({ status: 'authenticated', user, reason: null, expiresAt: null })
      },
      () => {
        if (controller.signal.aborted) return
        clearAccessToken()
        setState(ANONYMOUS)
      },
    )
    return () => {
      controller.abort()
    }
  }, [state.status])

  // Sign out when the token's lifetime runs out, rather than waiting for a failed request.
  useEffect(() => {
    if (state.expiresAt === null) return
    const timer = window.setTimeout(
      () => {
        endSession('expired')
      },
      Math.max(0, state.expiresAt - Date.now()),
    )
    return () => {
      window.clearTimeout(timer)
    }
  }, [state.expiresAt, endSession])

  const signIn = useCallback(async (email: string, password: string) => {
    const token = await unwrap(api.POST('/api/v1/auth/login', { body: { email, password } }))
    setAccessToken(token.access_token)
    try {
      const user = await fetchCurrentUser()
      setState({
        status: 'authenticated',
        user,
        reason: null,
        expiresAt: Date.now() + token.expires_in * 1000,
      })
      return user
    } catch (error) {
      clearAccessToken()
      throw error
    }
  }, [])

  const signOut = useCallback(() => {
    endSession('signed_out')
  }, [endSession])

  const value = useMemo<SessionValue>(
    () => ({ status: state.status, user: state.user, reason: state.reason, signIn, signOut }),
    [state.status, state.user, state.reason, signIn, signOut],
  )

  return <SessionContext value={value}>{children}</SessionContext>
}
