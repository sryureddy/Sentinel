import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { server } from '../mocks/server.ts'
import { renderAt } from '../test/render.tsx'

// Seed data (src/mocks/data.ts)
const NEW = '00000000-0000-4000-8000-000000000001' // discovered, critical, no owner, no history
const CONFIRMED = '00000000-0000-4000-8000-000000000002' // confirmed, owned, 3 events
const REMEDIATED = '00000000-0000-4000-8000-000000000006' // remediated (final)

async function openFinding(id: string) {
  const view = renderAt(`/findings/${id}`)
  await screen.findByRole('heading', { level: 1 })
  return view
}

function summary() {
  return within(screen.getByRole('region', { name: 'Summary' }))
}

function field(label: string) {
  const term = summary().getByText(label, { selector: 'dt' })
  const value = term.nextElementSibling
  if (!(value instanceof HTMLElement)) throw new Error(`No value for ${label}`)
  return value
}

async function activityItems() {
  const list = await screen.findByRole('list', { name: 'Activity' })
  return within(list).getAllByRole('listitem')
}

describe('FindingDetailPage', () => {
  it('shows the finding details', async () => {
    await openFinding(NEW)

    expect(
      screen.getByRole('heading', { level: 1, name: 'config/settings.py:12' }),
    ).toBeInTheDocument()
    expect(field('Severity')).toHaveTextContent('Critical')
    expect(field('Risk score')).toHaveTextContent('92.0')
    expect(field('Status')).toHaveTextContent('Discovered')
    expect(field('Location')).toHaveTextContent('config/settings.py:12')
    expect(field('Owner')).toHaveTextContent('Unassigned')
    expect(field('Detection confidence')).toHaveTextContent('100%')
    expect(within(field('Target')).getByRole('link', { name: 'payments-service' })).toHaveAttribute(
      'href',
      '/findings?target=payments-service',
    )
  })

  it('shows a loading state first', () => {
    renderAt(`/findings/${NEW}`)

    expect(screen.getByRole('status')).toHaveTextContent('Loading finding…')
  })

  it('shows a not-found state with a way back', async () => {
    renderAt('/findings/does-not-exist')

    expect(await screen.findByRole('heading', { name: 'Finding not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /back to findings/i })).toHaveAttribute(
      'href',
      '/findings',
    )
  })

  it('shows a safe error with a working retry', async () => {
    server.use(
      http.get('*/api/v1/findings/:id', () => HttpResponse.json({}, { status: 503 }), {
        once: true,
      }),
    )
    const { user } = renderAt(`/findings/${NEW}`)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load this finding')
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'config/settings.py:12' }),
    ).toBeInTheDocument()
  })

  it('works with the current backend, which has no owner or transitions yet', async () => {
    server.use(
      http.get('*/api/v1/findings/:id', ({ params }) =>
        HttpResponse.json({
          id: params.id,
          secret_id: '10000000-0000-4000-8000-000000000001',
          source: 'git',
          repository: 'payments-service',
          file_path: 'config/settings.py',
          line_number: 12,
          confidence: 1,
          risk_score: 92,
          severity: 'critical',
          status: 'discovered',
          created_at: '2026-11-30T09:00:00Z',
          updated_at: '2026-11-30T09:00:00Z',
        }),
      ),
      http.get('*/api/v1/findings/:id/events', () =>
        HttpResponse.json({ detail: 'Not Found' }, { status: 404 }),
      ),
    )
    await openFinding(NEW)

    expect(field('Owner')).toHaveTextContent('Unassigned')
    expect(screen.getByText('Status changes are not available yet.')).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load activity')
  })

  it('never renders secret identifiers or material', async () => {
    const { container } = await openFinding(NEW)
    await screen.findByText('No activity yet.')

    expect(container.innerHTML).not.toContain('10000000-0000-4000-8000-')
    expect(container.innerHTML.toLowerCase()).not.toContain('fingerprint')
  })
})

describe('activity timeline', () => {
  it('lists history newest first', async () => {
    await openFinding(CONFIRMED)

    const items = await activityItems()
    expect(items.map((item) => item.querySelector('p')?.textContent)).toEqual([
      'Note added',
      'Owner set to payments-team',
      'Status changed from Discovered to Confirmed',
    ])
    expect(items[0]).toHaveTextContent('Rotation scheduled with the payments team')
    expect(items[2]).toHaveTextContent('Verified the token is live')
    expect(items[2]).toHaveTextContent('system')
  })

  it('shows an empty state without history', async () => {
    await openFinding(NEW)

    expect(await screen.findByText('No activity yet.')).toBeInTheDocument()
  })

  it('shows an error when history cannot be loaded', async () => {
    server.use(
      http.get('*/api/v1/findings/:id/events', () => HttpResponse.json({}, { status: 500 })),
    )
    await openFinding(NEW)

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load activity')
  })
})

describe('status changes', () => {
  function statusSelect() {
    return screen.getByRole('combobox', { name: 'New status' })
  }

  it('offers only the transitions the API allows', async () => {
    await openFinding(CONFIRMED)

    const options = within(statusSelect()).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      'Choose a status…',
      'False positive',
      'Remediated',
    ])
    expect(screen.getByRole('button', { name: 'Update status' })).toBeDisabled()
  })

  it('changes the status with a comment and records it', async () => {
    const { user } = await openFinding(NEW)

    await user.selectOptions(statusSelect(), 'remediated')
    await user.type(screen.getByLabelText('Comment (optional)'), 'Key rotated')
    await user.click(screen.getByRole('button', { name: 'Update status' }))

    await waitFor(() => {
      expect(field('Status')).toHaveTextContent('Remediated')
    })
    expect(screen.getByText('Status changed to Remediated.')).toBeInTheDocument()
    const [latest] = await activityItems()
    expect(latest).toHaveTextContent('Status changed from Discovered to Remediated')
    expect(latest).toHaveTextContent('Key rotated')
    // Remediated is final, so the control is replaced by an explanation.
    expect(screen.queryByRole('combobox', { name: 'New status' })).not.toBeInTheDocument()
  })

  it('explains when no further changes are possible', async () => {
    await openFinding(REMEDIATED)

    expect(
      screen.getByText('Remediated is a final status; no further changes are possible.'),
    ).toBeInTheDocument()
  })

  it('shows the conflict message when a transition is rejected', async () => {
    server.use(
      http.patch('*/api/v1/findings/:id/status', () =>
        HttpResponse.json(
          { detail: 'Cannot change status from discovered to confirmed' },
          { status: 409 },
        ),
      ),
    )
    const { user } = await openFinding(NEW)

    await user.selectOptions(statusSelect(), 'confirmed')
    await user.click(screen.getByRole('button', { name: 'Update status' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot change status from discovered to confirmed',
    )
    expect(field('Status')).toHaveTextContent('Discovered')
  })

  it('updates the findings list after a change', async () => {
    const { user } = await openFinding(NEW)

    await user.selectOptions(statusSelect(), 'confirmed')
    await user.click(screen.getByRole('button', { name: 'Update status' }))
    await screen.findByText('Status changed to Confirmed.')
    await user.click(screen.getByRole('link', { name: /back to findings/i }))

    const table = await screen.findByRole('table', { name: 'Findings' })
    const row = within(table).getByRole('link', { name: 'config/settings.py:12' }).closest('tr')
    expect(row).toHaveTextContent('Confirmed')
  })
})

describe('owner', () => {
  it('sets and clears the owner', async () => {
    const { user } = await openFinding(NEW)
    const input = screen.getByRole('textbox', { name: 'Owner' })

    expect(screen.getByRole('button', { name: 'Save owner' })).toBeDisabled()
    await user.type(input, 'security-team')
    await user.click(screen.getByRole('button', { name: 'Save owner' }))

    await waitFor(() => {
      expect(field('Owner')).toHaveTextContent('security-team')
    })
    expect(at0(await activityItems())).toHaveTextContent('Owner set to security-team')

    await user.click(screen.getByRole('button', { name: 'Clear owner' }))

    await waitFor(() => {
      expect(field('Owner')).toHaveTextContent('Unassigned')
    })
    expect(at0(await activityItems())).toHaveTextContent('Owner security-team removed')
    expect(screen.queryByRole('button', { name: 'Clear owner' })).not.toBeInTheDocument()
  })

  it('prefills the current owner', async () => {
    await openFinding(CONFIRMED)

    expect(screen.getByRole('textbox', { name: 'Owner' })).toHaveValue('payments-team')
  })

  it('shows field errors from the API', async () => {
    server.use(
      http.patch('*/api/v1/findings/:id/owner', () =>
        HttpResponse.json(
          { detail: [{ loc: ['body', 'owner'], msg: 'Owner must be a team slug', type: 'x' }] },
          { status: 422 },
        ),
      ),
    )
    const { user } = await openFinding(NEW)

    await user.type(screen.getByRole('textbox', { name: 'Owner' }), 'Bad Owner')
    await user.click(screen.getByRole('button', { name: 'Save owner' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Owner must be a team slug')
  })
})

describe('remediation notes', () => {
  it('adds a note to the activity timeline', async () => {
    const { user } = await openFinding(NEW)
    const textarea = screen.getByRole('textbox', { name: 'Add a note' })

    expect(screen.getByRole('button', { name: 'Add note' })).toBeDisabled()
    await user.type(textarea, 'Asked the owner to rotate the key')
    await user.click(screen.getByRole('button', { name: 'Add note' }))

    await waitFor(() => {
      expect(textarea).toHaveValue('')
    })
    const [latest] = await activityItems()
    expect(latest).toHaveTextContent('Note added')
    expect(latest).toHaveTextContent('Asked the owner to rotate the key')
  })

  it('does not submit whitespace-only notes', async () => {
    const { user } = await openFinding(NEW)

    await user.type(screen.getByRole('textbox', { name: 'Add a note' }), '   ')

    expect(screen.getByRole('button', { name: 'Add note' })).toBeDisabled()
  })
})

function at0(items: HTMLElement[]): HTMLElement {
  const [first] = items
  if (first === undefined) throw new Error('No activity items')
  return first
}
