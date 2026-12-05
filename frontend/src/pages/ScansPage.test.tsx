import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { ScanCreateRequest, ScanStatus } from '../api/types.ts'
import { db } from '../mocks/data.ts'
import { server } from '../mocks/server.ts'
import { renderAt } from '../test/render.tsx'

type User = ReturnType<typeof renderAt>['user']

async function findRows() {
  const table = await screen.findByRole('table', { name: 'Scan history' })
  return within(table).getAllByRole('row').slice(1)
}

function startForm() {
  return within(screen.getByRole('form', { name: 'Start a scan' }))
}

function filters() {
  return within(screen.getByRole('region', { name: 'Filters' }))
}

async function openStartForm(user: User) {
  await findRows()
  await user.click(screen.getByRole('button', { name: 'Start scan' }))
  return startForm()
}

function addScans(count: number) {
  for (let i = 0; i < count; i += 1) {
    const n = String(i).padStart(12, '0')
    db.scans.push({
      scan_id: `21000000-0000-4000-8000-${n}`,
      execution_id: `31000000-0000-4000-8000-${n}`,
      target_id: 'payments-service',
      status: 'completed',
      created_at: new Date(Date.parse('2026-01-01T00:00:00Z') - i * 60_000).toISOString(),
      started_at: null,
      completed_at: null,
      failed_at: null,
      finding_count: 0,
      error: null,
    } satisfies ScanStatus)
  }
}

describe('scan history', () => {
  it('lists scans newest first with status, timing and findings', async () => {
    renderAt('/scans')

    const rows = await findRows()
    expect(rows).toHaveLength(3)

    const [failed, , completed] = rows.map((row) => within(row))
    expect(failed?.getByText('Failed')).toBeInTheDocument()
    expect(failed?.getByRole('link', { name: 'Scan of local-sandbox (Failed)' })).toHaveAttribute(
      'href',
      '/scans/20000000-0000-4000-8000-000000000003',
    )
    expect(failed?.getByText('1m 00s')).toBeInTheDocument()
    expect(completed?.getByText('Completed')).toBeInTheDocument()
    expect(completed?.getByText('payments-service')).toBeInTheDocument()
    expect(completed?.getByText('2m 00s')).toBeInTheDocument()
    expect(completed?.getByText('3')).toBeInTheDocument()
  })

  it('filters by status and keeps filters in the URL', async () => {
    const { router, user } = renderAt('/scans')
    await findRows()

    await user.selectOptions(filters().getByLabelText('Status'), 'failed')

    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=failed')
    })
    expect(await findRows()).toHaveLength(1)
  })

  it('applies filters from the URL and clears them', async () => {
    const { router, user } = renderAt('/scans?status=completed')

    expect(await findRows()).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))

    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    expect(await findRows()).toHaveLength(3)
  })

  it('paginates', async () => {
    addScans(25)
    const { router, user } = renderAt('/scans')

    expect(await findRows()).toHaveLength(20)
    expect(screen.getByText('Showing 1–20 of 28')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))

    await waitFor(() => {
      expect(router.state.location.search).toBe('?page=2')
    })
    expect(await findRows()).toHaveLength(8)
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('opens a scan when its row is clicked', async () => {
    const { router, user } = renderAt('/scans')
    const [first] = await findRows()
    if (first === undefined) throw new Error('no rows')

    await user.click(within(first).getByText('Failed'))

    expect(router.state.location.pathname).toBe('/scans/20000000-0000-4000-8000-000000000003')
  })

  it('shows empty states', async () => {
    db.scans = []
    renderAt('/scans')

    expect(await screen.findByRole('heading', { name: 'No scans yet' })).toBeInTheDocument()
  })

  it('shows a safe error with a working retry', async () => {
    server.use(
      http.get('*/api/v1/scans', () => HttpResponse.json({}, { status: 503 }), { once: true }),
    )
    const { user } = renderAt('/scans')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load scans')
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(await findRows()).toHaveLength(3)
  })
})

describe('starting a scan', () => {
  it('opens with the target from the URL selected and the history filtered', async () => {
    renderAt('/scans?target=infra-terraform')

    expect(await findRows()).toHaveLength(1)
    expect(startForm().getByLabelText('Target')).toHaveValue('infra-terraform')
  })

  it('starts a scan and follows it until it completes', async () => {
    const { router, user } = renderAt('/scans')
    const form = await openStartForm(user)

    await user.selectOptions(form.getByLabelText('Target'), 'payments-service')
    await user.click(form.getByRole('button', { name: 'Start scan' }))

    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/^\/scans\/2.+/)
    })
    expect(
      await screen.findByText('Scanning… this page updates automatically.'),
    ).toBeInTheDocument()
    expect(
      await screen.findByText('Scan completed with 3 findings.', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'View findings for payments-service' }),
    ).toHaveAttribute('href', '/findings?target=payments-service')
  })

  it('sends the chosen configuration', async () => {
    let body: ScanCreateRequest | null = null
    server.use(
      http.post('*/api/v1/scans', async ({ request }) => {
        body = (await request.json()) as ScanCreateRequest
        return HttpResponse.json({ detail: 'stop here' }, { status: 409 })
      }),
    )
    const { user } = renderAt('/scans?target=local-sandbox')
    const form = startForm()

    await user.selectOptions(form.getByLabelText('Exposure'), 'public')
    await user.click(form.getByLabelText('Scan the full commit history (slower)'))
    await user.click(
      form.getByLabelText('Target can reach high-impact resources (raises risk scores)'),
    )
    await user.click(form.getByRole('button', { name: 'Start scan' }))

    await screen.findByRole('alert')
    expect(body).toEqual({
      target_id: 'local-sandbox',
      scanners: ['git'],
      options: { scan_history: true },
      exposure: 'public',
      high_impact_resource: true,
    })
  })

  it('validates the form before sending', async () => {
    const { user } = renderAt('/scans')
    const form = await openStartForm(user)

    await user.click(form.getByLabelText('Git secrets (Gitleaks)'))
    await user.click(form.getByRole('button', { name: 'Start scan' }))

    expect(form.getByText('Choose a target.')).toBeInTheDocument()
    expect(form.getByText('Choose at least one scanner.')).toBeInTheDocument()
  })

  it.each([
    ['viewer', null, 'Insufficient permissions'],
    ['admin', 404, 'This target no longer exists. Choose another target.'],
    ['admin', 422, 'unknown scanner(s): trivy'],
  ] as const)('explains rejected scans (%s, %s)', async (role, status, message) => {
    if (status !== null) {
      server.use(
        http.post('*/api/v1/scans', () =>
          HttpResponse.json(
            { detail: status === 404 ? 'Target not found' : 'unknown scanner(s): trivy' },
            { status },
          ),
        ),
      )
    }
    const { user } = renderAt('/scans?target=payments-service', { as: role })

    await user.click(startForm().getByRole('button', { name: 'Start scan' }))

    expect(await startForm().findByRole('alert')).toHaveTextContent(message)
  })

  it('can be cancelled', async () => {
    const { user } = renderAt('/scans')
    const form = await openStartForm(user)

    await user.click(form.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('form', { name: 'Start a scan' })).not.toBeInTheDocument()
  })
})
