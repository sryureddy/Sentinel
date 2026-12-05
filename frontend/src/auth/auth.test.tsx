import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { getAccessToken } from '../api/auth.ts'
import { expireToken, MOCK_ACCOUNTS, MOCK_TOKENS } from '../mocks/auth.ts'
import { server } from '../mocks/server.ts'
import { renderAt } from '../test/render.tsx'
import { safeRedirect } from './redirect.ts'

const ANALYST = MOCK_ACCOUNTS.analyst

function emailInput() {
  return screen.getByLabelText('Email')
}

function passwordInput() {
  return screen.getByLabelText('Password')
}

async function signIn(
  user: ReturnType<typeof renderAt>['user'],
  email: string = ANALYST.user.email,
  password: string = ANALYST.password,
) {
  await user.type(emailInput(), email)
  await user.type(passwordInput(), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

function mainNav() {
  return screen.getByRole('navigation', { name: 'Main' })
}

function sidebar() {
  const aside = mainNav().closest('aside')
  if (aside === null) throw new Error('Sidebar not found')
  return within(aside)
}

describe('protected routes', () => {
  it('redirect to the login page when signed out', async () => {
    const { router } = renderAt('/findings?severity=critical', { as: null })

    expect(await screen.findByRole('heading', { name: 'Sign in to Sentinel' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it('return to the requested page after signing in', async () => {
    const { router, user } = renderAt('/findings?severity=critical', { as: null })
    await screen.findByRole('heading', { name: 'Sign in to Sentinel' })

    await signIn(user)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/findings')
    })
    expect(router.state.location.search).toBe('?severity=critical')
    expect(getAccessToken()).toMatch(/^mock-session-/)
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('restore a session from an existing token', async () => {
    renderAt('/scans', { as: 'viewer', restore: true })

    expect(screen.getByRole('status')).toHaveTextContent('Checking your session…')
    expect(await screen.findByText(MOCK_ACCOUNTS.viewer.user.email)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Scans' })).toBeInTheDocument()
  })

  it('send an invalid stored token to the login page', async () => {
    expireToken(MOCK_TOKENS.viewer)
    const { router } = renderAt('/scans', { as: 'viewer', restore: true })

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    expect(getAccessToken()).toBeNull()
  })
})

describe('login page', () => {
  it('signs in and goes to the dashboard by default', async () => {
    const { router, user } = renderAt('/login', { as: null })

    await signIn(user)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
    expect(await screen.findByText(ANALYST.user.email)).toBeInTheDocument()
  })

  it('accepts email with different case and surrounding spaces', async () => {
    const { router, user } = renderAt('/login', { as: null })

    await signIn(user, `  ${ANALYST.user.email.toUpperCase()} `)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('shows an error for wrong credentials without treating it as an expired session', async () => {
    const { router, user } = renderAt('/login', { as: null })

    await signIn(user, ANALYST.user.email, 'wrong-password')

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    expect(router.state.location.pathname).toBe('/login')
    expect(passwordInput()).toHaveValue('')
    expect(emailInput()).toHaveValue(ANALYST.user.email)
    expect(screen.queryByText(/session has expired/i)).not.toBeInTheDocument()
    expect(getAccessToken()).toBeNull()
  })

  it('validates the form before sending it', async () => {
    let requests = 0
    server.use(
      http.post('*/api/v1/auth/login', () => {
        requests += 1
        return HttpResponse.json({}, { status: 500 })
      }),
    )
    const { user } = renderAt('/login', { as: null })

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(emailInput()).toHaveAttribute('aria-invalid', 'true')

    await user.type(emailInput(), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()
    expect(requests).toBe(0)
  })

  it('shows field errors from the API', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json(
          { detail: [{ loc: ['body', 'password'], msg: 'Password is too long', type: 'x' }] },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderAt('/login', { as: null })

    await signIn(user)

    expect(await screen.findByText('Password is too long')).toBeInTheDocument()
  })

  it('shows a safe message when the server is unreachable', async () => {
    server.use(http.post('*/api/v1/auth/login', () => HttpResponse.error()))
    const { user } = renderAt('/login', { as: null })

    await signIn(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server')
  })

  it('redirects away when already signed in', async () => {
    const { router } = renderAt('/login')

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('ignores unsafe redirect targets', async () => {
    const { router, user } = renderAt('/login', {
      as: null,
      state: { from: '//evil.example.com/phish' },
    })

    await signIn(user)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })
})

describe('signing out', () => {
  it('shows the current user and signs out', async () => {
    const { router, user, queryClient } = renderAt('/findings', { as: 'analyst' })
    await screen.findByRole('table', { name: 'Findings' })

    expect(sidebar().getByText(ANALYST.user.email)).toBeInTheDocument()
    expect(sidebar().getByText('Analyst')).toBeInTheDocument()

    await user.click(sidebar().getByRole('button', { name: 'Sign out' }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    expect(screen.getByRole('status')).toHaveTextContent('You have been signed out.')
    expect(getAccessToken()).toBeNull()
    // Cached data is dropped so the next user cannot see it.
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('starts at the dashboard after signing back in', async () => {
    const { router, user } = renderAt('/scans', { as: 'analyst' })
    await screen.findByRole('heading', { level: 1, name: 'Scans' })

    await user.click(sidebar().getByRole('button', { name: 'Sign out' }))
    await screen.findByRole('heading', { name: 'Sign in to Sentinel' })
    await signIn(user)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })
})

describe('expired sessions', () => {
  it('return to the login page with a message when the API answers 401', async () => {
    expireToken(MOCK_TOKENS.admin)
    const { router, user } = renderAt('/findings?status=confirmed')

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your session has expired. Please sign in again.',
    )
    expect(getAccessToken()).toBeNull()

    // Signing in again returns to the page the user was on.
    await signIn(user)
    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=confirmed')
    })
  })

  it('end when the token lifetime runs out', async () => {
    server.use(
      http.post('*/api/v1/auth/login', () =>
        HttpResponse.json({ access_token: MOCK_TOKENS.analyst, expires_in: 1 }),
      ),
    )
    const { router, user } = renderAt('/login', { as: null })

    await signIn(user)
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/login')
      },
      { timeout: 3000 },
    )
    expect(screen.getByRole('status')).toHaveTextContent('Your session has expired.')
  })
})

describe('permissions', () => {
  it('shows the API message when a role is not allowed to act', async () => {
    const { user } = renderAt('/findings/00000000-0000-4000-8000-000000000001', { as: 'viewer' })
    await screen.findByRole('heading', { level: 1, name: 'config/settings.py:12' })

    await user.selectOptions(screen.getByRole('combobox', { name: 'New status' }), 'confirmed')
    await user.click(screen.getByRole('button', { name: 'Update status' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient permissions')
  })
})

describe('safeRedirect', () => {
  it.each([
    ['/findings?severity=high', '/findings?severity=high'],
    ['/', '/'],
    ['//evil.example.com', '/'],
    ['https://evil.example.com', '/'],
    ['findings', '/'],
    [undefined, '/'],
    [42, '/'],
  ])('%s -> %s', (from, expected) => {
    expect(safeRedirect(from)).toBe(expected)
  })
})
