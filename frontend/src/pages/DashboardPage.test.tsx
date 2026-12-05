import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { FindingSummary } from '../api/types.ts'
import { db } from '../mocks/data.ts'
import { server } from '../mocks/server.ts'
import { renderAt } from '../test/render.tsx'

function tile(label: string) {
  const summary = within(screen.getByRole('region', { name: 'Summary' }))
  const term = summary.getByText(label, { selector: 'dt' })
  if (!(term.nextElementSibling instanceof HTMLElement)) throw new Error(`No value for ${label}`)
  return term.nextElementSibling
}

function chart(name: string) {
  return within(screen.getByRole('region', { name }))
}

async function waitForDashboard() {
  await screen.findByRole('region', { name: 'Findings by severity' })
}

describe('DashboardPage', () => {
  it('shows summary tiles from the API', async () => {
    renderAt('/')
    await waitForDashboard()

    // Seed data: 7 findings; open critical/high = 2 critical discovered + 1 high confirmed.
    expect(tile('Total findings')).toHaveTextContent('7')
    expect(tile('Open critical/high')).toHaveTextContent('3')
    expect(tile('Resolved')).toHaveTextContent('2')
  })

  it('uses the summary API rather than counting findings itself', async () => {
    const summary: FindingSummary = {
      total: 1234,
      by_severity: { critical: 400, high: 300, medium: 334, low: 200 },
      by_status: { discovered: 1000, confirmed: 100, false_positive: 34, remediated: 100 },
      by_target: [{ target_id: 'big-monorepo', count: 1234 }],
    }
    server.use(http.get('*/api/v1/findings/summary', () => HttpResponse.json(summary)))
    renderAt('/')
    await waitForDashboard()

    expect(tile('Total findings')).toHaveTextContent('1234')
    expect(tile('Resolved')).toHaveTextContent('134')
    expect(
      chart('Findings by severity').getByRole('link', { name: 'Critical: 400 findings' }),
    ).toBeInTheDocument()
    expect(
      chart('Findings by target').getByRole('link', { name: 'big-monorepo: 1234 findings' }),
    ).toBeInTheDocument()
  })

  it('charts findings by severity, linking to the filtered findings list', async () => {
    const { router, user } = renderAt('/')
    await waitForDashboard()

    const links = chart('Findings by severity').getAllByRole('link')
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Critical: 2 findings',
      'High: 2 findings',
      'Medium: 2 findings',
      'Low: 1 finding',
    ])
    await user.click(chart('Findings by severity').getByRole('link', { name: /^Critical/ }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/findings')
    })
    expect(router.state.location.search).toBe('?severity=critical')
    expect(await screen.findByRole('heading', { level: 1, name: 'Findings' })).toBeInTheDocument()
  })

  it('charts findings by status with links', async () => {
    renderAt('/')
    await waitForDashboard()

    const status = chart('Findings by status')
    expect(status.getByRole('link', { name: 'Discovered: 4 findings' })).toHaveAttribute(
      'href',
      '/findings?status=discovered',
    )
    expect(status.getByRole('link', { name: 'False positive: 1 finding' })).toHaveAttribute(
      'href',
      '/findings?status=false_positive',
    )
  })

  it('charts findings by target, most findings first', async () => {
    renderAt('/')
    await waitForDashboard()

    const links = chart('Findings by target').getAllByRole('link')
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'infra-terraform: 3 findings',
      'payments-service: 3 findings',
      'local-sandbox: 1 finding',
    ])
    expect(links[0]).toHaveAttribute('href', '/findings?target=infra-terraform')
  })

  it('limits the target chart and says how many are hidden', async () => {
    const summary: FindingSummary = {
      total: 10,
      by_severity: {},
      by_status: {},
      by_target: Array.from({ length: 10 }, (_, i) => ({
        target_id: `repo-${String(i)}`,
        count: 1,
      })),
    }
    server.use(http.get('*/api/v1/findings/summary', () => HttpResponse.json(summary)))
    renderAt('/')
    await waitForDashboard()

    const target = chart('Findings by target')
    expect(target.getAllByRole('link', { name: /^repo-/ })).toHaveLength(8)
    expect(target.getByText(/2 more on the/)).toBeInTheDocument()
  })

  it('lists recent scans with their status', async () => {
    renderAt('/')

    const recent = within(await screen.findByRole('region', { name: 'Recent scans' }))
    const items = recent.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(recent.getByRole('link', { name: 'Scan of local-sandbox (Failed)' })).toHaveAttribute(
      'href',
      '/scans/20000000-0000-4000-8000-000000000003',
    )
    expect(within(items[2] ?? document.body).getByText('3 findings')).toBeInTheDocument()
    expect(recent.getByRole('link', { name: 'View all scans' })).toHaveAttribute('href', '/scans')
  })

  it('shows an empty state before any scan has run', async () => {
    db.scans = []
    db.findings = []
    renderAt('/')

    expect(await screen.findByRole('heading', { name: 'No scans yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start a scan' })).toHaveAttribute('href', '/scans')
    expect(screen.queryByRole('region', { name: 'Findings by severity' })).not.toBeInTheDocument()
  })

  it('shows a safe error with a working retry', async () => {
    server.use(
      http.get('*/api/v1/findings/summary', () => HttpResponse.json({}, { status: 503 }), {
        once: true,
      }),
    )
    const { user } = renderAt('/')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load the dashboard')
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))

    await waitForDashboard()
    expect(tile('Total findings')).toHaveTextContent('7')
  })
})
