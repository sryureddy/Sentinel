import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { db } from '../mocks/data.ts'
import { server } from '../mocks/server.ts'
import { renderAt } from '../test/render.tsx'

/** Element at index, failing the test clearly if it is missing. */
function at<T>(items: readonly T[], index: number): T {
  const item = items.at(index)
  if (item === undefined) throw new Error(`No element at index ${String(index)}`)
  return item
}

async function findRows() {
  const table = await screen.findByRole('table', { name: 'Findings' })
  // First row group is the header.
  return within(table).getAllByRole('row').slice(1)
}

function addFindings(count: number) {
  const template = at(db.findings, 0)
  for (let i = 0; i < count; i += 1) {
    db.findings.push({
      ...template,
      id: `90000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      file_path: `generated/file-${String(i)}.py`,
      created_at: new Date(Date.parse('2026-01-01T00:00:00Z') - i * 60_000).toISOString(),
    })
  }
}

function select(name: string) {
  return screen.getByRole('combobox', { name })
}

describe('FindingsPage', () => {
  it('lists findings with severity, risk score, location, target and status', async () => {
    renderAt('/findings')

    const rows = await findRows()
    expect(rows).toHaveLength(7)

    // Newest first, as returned by the API.
    const cells = within(at(rows, 0)).getAllByRole('cell')
    expect(cells.map((cell) => cell.textContent)).toEqual([
      'Medium',
      '33.0',
      '.env.example:5',
      'local-sandbox',
      'Discovered',
      expect.any(String),
    ])
  })

  it('shows a loading state first', () => {
    renderAt('/findings')

    expect(screen.getByRole('status')).toHaveTextContent('Loading findings…')
  })

  it('applies filters from the URL on load', async () => {
    renderAt('/findings?severity=critical&target=infra-terraform')

    const rows = await findRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('modules/iam/main.tf:44')
    expect(select('Severity')).toHaveValue('critical')
    await waitFor(() => {
      expect(select('Target')).toHaveValue('infra-terraform')
    })
  })

  it('updates the results and the URL when a filter changes', async () => {
    addFindings(30)
    const { router, user } = renderAt('/findings?page=2')
    await findRows()

    await user.selectOptions(select('Status'), 'remediated')

    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=remediated')
    })
    const rows = await findRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Remediated')
  })

  it('keeps filters after a reload', async () => {
    const first = renderAt('/findings')
    await findRows()
    await first.user.selectOptions(select('Severity'), 'high')
    await waitFor(() => {
      expect(first.router.state.location.search).toBe('?severity=high')
    })
    const url = `${first.router.state.location.pathname}${first.router.state.location.search}`
    first.unmount()

    renderAt(url)

    expect(await findRows()).toHaveLength(2)
    expect(select('Severity')).toHaveValue('high')
  })

  it('offers targets from the targets API', async () => {
    renderAt('/findings')

    await waitFor(() => {
      expect(
        within(select('Target'))
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['All', 'infra-terraform', 'local-sandbox', 'payments-service'])
    })
  })

  it('ignores invalid filter values in the URL', async () => {
    renderAt('/findings?severity=extreme&status=nope&page=abc&size=7')

    expect(await findRows()).toHaveLength(7)
    expect(select('Severity')).toHaveValue('')
    expect(select('Status')).toHaveValue('')
  })

  it('clears all filters', async () => {
    const { router, user } = renderAt('/findings?severity=low&status=remediated')
    await findRows()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))

    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    expect(await findRows()).toHaveLength(7)
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })

  it('explains when no findings match the filters', async () => {
    const { user } = renderAt('/findings?severity=low&target=payments-service')

    expect(
      await screen.findByRole('heading', { name: 'No findings match these filters' }),
    ).toBeInTheDocument()
    const clearButtons = screen.getAllByRole('button', { name: 'Clear filters' })
    await user.click(at(clearButtons, -1))
    expect(await findRows()).toHaveLength(7)
  })

  it('shows an empty state when there are no findings at all', async () => {
    db.findings = []
    renderAt('/findings')

    expect(await screen.findByRole('heading', { name: 'No findings yet' })).toBeInTheDocument()
  })

  it('paginates on the server', async () => {
    addFindings(30)
    const { router, user } = renderAt('/findings')

    expect(await findRows()).toHaveLength(25)
    expect(screen.getByText('Showing 1–25 of 37')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Next' }))

    await waitFor(() => {
      expect(screen.getByText('Showing 26–37 of 37')).toBeInTheDocument()
    })
    expect(router.state.location.search).toBe('?page=2')
    expect(await findRows()).toHaveLength(12)
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
  })

  it('changes the page size and returns to the first page', async () => {
    addFindings(30)
    const { router, user } = renderAt('/findings?page=2')
    await findRows()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Per page' }), '10')

    await waitFor(() => {
      expect(router.state.location.search).toBe('?size=10')
    })
    expect(await findRows()).toHaveLength(10)
    expect(screen.getByText('Showing 1–10 of 37')).toBeInTheDocument()
  })

  it('handles a page number past the end', async () => {
    const { router, user } = renderAt('/findings?page=9')

    await user.click(await screen.findByRole('button', { name: 'Go to first page' }))

    await waitFor(() => {
      expect(router.state.location.search).toBe('')
    })
    expect(await findRows()).toHaveLength(7)
  })

  it('opens the finding detail page when a row is clicked', async () => {
    const { router, user } = renderAt('/findings?severity=critical&target=payments-service')
    const rows = await findRows()

    await user.click(within(at(rows, 0)).getByText('payments-service'))

    expect(router.state.location.pathname).toBe('/findings/00000000-0000-4000-8000-000000000001')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'config/settings.py:12' }),
    ).toBeInTheDocument()
  })

  it('links each row for keyboard users', async () => {
    renderAt('/findings?severity=critical&target=payments-service')
    const rows = await findRows()

    expect(
      within(at(rows, 0)).getByRole('link', { name: 'config/settings.py:12' }),
    ).toHaveAttribute('href', '/findings/00000000-0000-4000-8000-000000000001')
  })

  it('shows a safe error with a working retry', async () => {
    server.use(
      http.get(
        '*/api/v1/findings',
        () => HttpResponse.json({ detail: 'psycopg2 password=hunter2' }, { status: 500 }),
        { once: true },
      ),
    )
    const { user } = renderAt('/findings')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load findings')
    expect(alert).toHaveTextContent('The server is temporarily unavailable')
    expect(alert).not.toHaveTextContent('hunter2')

    await user.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(await findRows()).toHaveLength(7)
  })

  it('never renders secret identifiers or material', async () => {
    const { container } = renderAt('/findings')
    await findRows()

    const html = container.innerHTML
    expect(html).not.toContain('10000000-0000-4000-8000-') // secret_id values
    expect(html.toLowerCase()).not.toContain('fingerprint')
  })
})
