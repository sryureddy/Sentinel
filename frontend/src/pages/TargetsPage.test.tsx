import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { db } from '../mocks/data.ts'
import { server } from '../mocks/server.ts'
import { renderAt } from '../test/render.tsx'

async function findTable() {
  return screen.findByRole('table', { name: 'Targets' })
}

function rowFor(table: HTMLElement, id: string) {
  const header = within(table).getByRole('rowheader', { name: id })
  const row = header.closest('tr')
  if (row === null) throw new Error(`No row for ${id}`)
  return within(row)
}

function form() {
  return within(screen.getByRole('form', { name: 'Add target' }))
}

async function openForm(user: ReturnType<typeof renderAt>['user']) {
  await findTable()
  await user.click(screen.getByRole('button', { name: 'Add target' }))
  return form()
}

describe('TargetsPage', () => {
  it('lists targets from the API', async () => {
    renderAt('/targets')

    const table = await findTable()
    expect(within(table).getAllByRole('row')).toHaveLength(4) // header + 3 targets

    const payments = rowFor(table, 'payments-service')
    expect(payments.getByText('GitHub')).toBeInTheDocument()
    expect(payments.getByText('https://github.com/acme/payments-service.git')).toBeInTheDocument()
    expect(payments.getByText('main')).toBeInTheDocument()
    expect(
      payments.getByRole('link', { name: 'Start a scan of payments-service' }),
    ).toHaveAttribute('href', '/scans?target=payments-service')
    expect(payments.getByRole('link', { name: 'Findings for payments-service' })).toHaveAttribute(
      'href',
      '/findings?target=payments-service',
    )

    const sandbox = rowFor(table, 'local-sandbox')
    expect(sandbox.getByText('Generic Git')).toBeInTheDocument()
    expect(sandbox.getByText('—')).toBeInTheDocument()
  })

  it('shows a loading state first', () => {
    renderAt('/targets')

    expect(screen.getByText('Loading targets…')).toBeInTheDocument()
  })

  it('shows a safe error with a working retry', async () => {
    server.use(
      http.get('*/api/v1/targets', () => HttpResponse.json({ detail: 'db' }, { status: 500 }), {
        once: true,
      }),
    )
    const { user } = renderAt('/targets')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Could not load targets')
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(await findTable()).toBeInTheDocument()
  })

  it('shows an empty state that opens the form', async () => {
    db.targets = []
    const { user } = renderAt('/targets')

    expect(await screen.findByRole('heading', { name: 'No targets yet' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add your first target' }))

    expect(screen.getByRole('form', { name: 'Add target' })).toBeInTheDocument()
  })
})

describe('adding a target', () => {
  it('registers a target and lists it', async () => {
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.type(f.getByLabelText('ID'), 'new-repo')
    await user.selectOptions(f.getByLabelText('Provider'), 'gitlab')
    await user.type(f.getByLabelText('Repository URL or path'), 'git@gitlab.com:acme/new-repo.git')
    await user.type(f.getByLabelText('Default branch (optional)'), 'develop')
    await user.click(f.getByRole('button', { name: 'Add target' }))

    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Add target' })).not.toBeInTheDocument()
    })
    expect(screen.getByText(/Added/)).toHaveTextContent('Added new-repo. Start a scan')
    expect(screen.getByRole('link', { name: 'Start a scan' })).toHaveAttribute(
      'href',
      '/scans?target=new-repo',
    )
    const row = rowFor(await findTable(), 'new-repo')
    expect(row.getByText('GitLab')).toBeInTheDocument()
    expect(row.getByText('develop')).toBeInTheDocument()
  })

  it('trims values and sends a blank branch as null', async () => {
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.type(f.getByLabelText('ID'), '  trimmed  ')
    await user.selectOptions(f.getByLabelText('Provider'), 'generic_git')
    await user.type(f.getByLabelText('Repository URL or path'), ' /srv/git/my repo ')
    await user.click(f.getByRole('button', { name: 'Add target' }))

    await waitFor(() => {
      expect(db.targets.find((t) => t.id === 'trimmed')).toEqual({
        id: 'trimmed',
        provider: 'generic_git',
        url: '/srv/git/my repo',
        default_branch: null,
      })
    })
  })

  it('validates before sending and updates errors as the user types', async () => {
    let requests = 0
    server.use(
      http.post('*/api/v1/targets', () => {
        requests += 1
        return HttpResponse.json({}, { status: 500 })
      }),
    )
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.click(f.getByRole('button', { name: 'Add target' }))

    expect(f.getByText('Enter an ID.')).toBeInTheDocument()
    expect(f.getByText('Choose a provider.')).toBeInTheDocument()
    expect(f.getByText('Enter a repository URL or path.')).toBeInTheDocument()
    expect(f.getByLabelText('ID')).toHaveAttribute('aria-invalid', 'true')
    expect(requests).toBe(0)

    await user.type(f.getByLabelText('ID'), 'ok-id')
    expect(f.queryByText('Enter an ID.')).not.toBeInTheDocument()
    expect(f.getByLabelText('ID')).toHaveAttribute('aria-invalid', 'false')
  })

  it('rejects credentials in the URL without sending them', async () => {
    let requests = 0
    server.use(
      http.post('*/api/v1/targets', () => {
        requests += 1
        return HttpResponse.json({}, { status: 500 })
      }),
    )
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.type(f.getByLabelText('ID'), 'leaky')
    await user.selectOptions(f.getByLabelText('Provider'), 'github')
    await user.type(f.getByLabelText('Repository URL or path'), 'https://ghp_token@github.com/a/b')
    await user.click(f.getByRole('button', { name: 'Add target' }))

    expect(f.getByText('Do not include credentials or tokens in the URL.')).toBeInTheDocument()
    expect(requests).toBe(0)
  })

  it('shows a duplicate ID on the ID field', async () => {
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.type(f.getByLabelText('ID'), 'payments-service')
    await user.selectOptions(f.getByLabelText('Provider'), 'github')
    await user.type(f.getByLabelText('Repository URL or path'), 'https://github.com/acme/other.git')
    await user.click(f.getByRole('button', { name: 'Add target' }))

    expect(await f.findByText('A target with this ID already exists.')).toBeInTheDocument()

    // Editing the field clears the server error.
    await user.type(f.getByLabelText('ID'), '-2')
    expect(f.queryByText('A target with this ID already exists.')).not.toBeInTheDocument()
  })

  it('shows validation errors from the API next to the field', async () => {
    server.use(
      http.post('*/api/v1/targets', () =>
        HttpResponse.json(
          {
            detail: [
              {
                loc: ['body', 'url'],
                msg: 'Value error, repository URL must include a host',
                type: 'value_error',
              },
            ],
          },
          { status: 422 },
        ),
      ),
    )
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.type(f.getByLabelText('ID'), 'svc')
    await user.selectOptions(f.getByLabelText('Provider'), 'github')
    await user.type(f.getByLabelText('Repository URL or path'), 'https://github.com/a/b')
    await user.click(f.getByRole('button', { name: 'Add target' }))

    expect(await f.findByText('Repository URL must include a host')).toBeInTheDocument()
  })

  it('explains when the role may not add targets', async () => {
    const { user } = renderAt('/targets', { as: 'analyst' })
    const f = await openForm(user)

    await user.type(f.getByLabelText('ID'), 'svc')
    await user.selectOptions(f.getByLabelText('Provider'), 'github')
    await user.type(f.getByLabelText('Repository URL or path'), 'https://github.com/a/b')
    await user.click(f.getByRole('button', { name: 'Add target' }))

    expect(await f.findByRole('alert')).toHaveTextContent('Insufficient permissions')
  })

  it('can be cancelled', async () => {
    const { user } = renderAt('/targets')
    const f = await openForm(user)

    await user.click(f.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('form', { name: 'Add target' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add target' })).toBeInTheDocument()
  })
})
