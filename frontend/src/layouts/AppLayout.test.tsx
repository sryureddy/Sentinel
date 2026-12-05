import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderAt } from '../test/render.tsx'
import { NAV_ITEMS } from './navigation.ts'

function mainNav() {
  return screen.getByRole('navigation', { name: 'Main' })
}

describe('navigation', () => {
  it('shows a link for every main route', () => {
    renderAt('/')

    const links = within(mainNav()).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(NAV_ITEMS.map((item) => item.label))
  })

  it.each([
    ['Dashboard', '/', 'Dashboard'],
    ['Targets', '/targets', 'Targets'],
    ['Scans', '/scans', 'Scans'],
    ['Findings', '/findings', 'Findings'],
  ])('navigates to %s', async (label, path, heading) => {
    const { router, user } = renderAt(path === '/' ? '/findings' : '/')

    await user.click(within(mainNav()).getByRole('link', { name: label }))

    expect(router.state.location.pathname).toBe(path)
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
  })

  it('marks only the current route as active', () => {
    renderAt('/scans')

    const nav = within(mainNav())
    expect(nav.getByRole('link', { name: 'Scans' })).toHaveAttribute('aria-current', 'page')
    expect(nav.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
    expect(nav.getByRole('link', { name: 'Findings' })).not.toHaveAttribute('aria-current')
  })

  it('keeps Findings active on a finding detail page', () => {
    renderAt('/findings/abc-123')

    expect(within(mainNav()).getByRole('link', { name: 'Findings' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('opens and closes the mobile menu', async () => {
    const { user } = renderAt('/')
    const toggle = screen.getByRole('button', { name: 'Menu' })

    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('navigation', { name: 'Mobile' })).not.toBeInTheDocument()

    await user.click(toggle)

    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument()
  })

  it('closes the mobile menu after navigating', async () => {
    const { router, user } = renderAt('/')

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile' })
    await user.click(within(mobileNav).getByRole('link', { name: 'Targets' }))

    expect(router.state.location.pathname).toBe('/targets')
    expect(screen.queryByRole('navigation', { name: 'Mobile' })).not.toBeInTheDocument()
  })

  it('provides a skip link to the main content', () => {
    renderAt('/')

    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute(
      'href',
      '#main-content',
    )
  })
})

describe('routing', () => {
  it('renders the finding detail page for the id in the URL', async () => {
    renderAt('/findings/00000000-0000-4000-8000-000000000001')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'config/settings.py:12' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to findings/i })).toHaveAttribute(
      'href',
      '/findings',
    )
  })

  it('renders the login page without the app navigation', () => {
    renderAt('/login', { as: null })

    expect(screen.getByRole('heading', { name: 'Sign in to Sentinel' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  })

  it.each(['/does-not-exist', '/targets/unknown/deep', '/findings/1/extra'])(
    'shows a 404 page for %s',
    (path) => {
      renderAt(path)

      expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute('href', '/')
      expect(mainNav()).toBeInTheDocument()
    },
  )
})
