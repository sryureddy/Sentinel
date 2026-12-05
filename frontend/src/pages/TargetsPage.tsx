import { useState } from 'react'
import { Link } from 'react-router'

import { useTargets } from '../api/queries.ts'
import type { RepositoryTarget } from '../api/types.ts'
import { EmptyState } from '../components/EmptyState.tsx'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { PageHeader } from '../components/PageHeader.tsx'
import { buttonClass, primaryButtonClass } from '../components/styles.ts'
import { AddTargetForm } from '../targets/AddTargetForm.tsx'
import { PROVIDER_LABELS } from '../targets/validation.ts'

const LINK_CLASS =
  'text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

function TargetsTable({ targets }: { targets: RepositoryTarget[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="min-w-full divide-y divide-border text-sm">
        <caption className="sr-only">Targets</caption>
        <thead className="bg-surface-muted text-left text-xs font-medium tracking-wide text-muted uppercase">
          <tr>
            <th scope="col" className="px-4 py-3">
              ID
            </th>
            <th scope="col" className="px-4 py-3">
              Provider
            </th>
            <th scope="col" className="px-4 py-3">
              Location
            </th>
            <th scope="col" className="px-4 py-3">
              Default branch
            </th>
            <th scope="col" className="px-4 py-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {targets.map((target) => (
            <tr key={target.id}>
              <th scope="row" className="px-4 py-3 text-left font-medium whitespace-nowrap">
                {target.id}
              </th>
              <td className="px-4 py-3 whitespace-nowrap">{PROVIDER_LABELS[target.provider]}</td>
              <td className="max-w-md px-4 py-3 font-mono break-all">{target.url}</td>
              <td className="px-4 py-3 whitespace-nowrap">
                {target.default_branch ?? <span className="text-muted">—</span>}
              </td>
              <td className="px-4 py-3 whitespace-nowrap">
                <div className="flex justify-end gap-3">
                  <Link
                    to={`/findings?target=${encodeURIComponent(target.id)}`}
                    className={LINK_CLASS}
                    aria-label={`Findings for ${target.id}`}
                  >
                    Findings
                  </Link>
                  <Link
                    to={`/scans?target=${encodeURIComponent(target.id)}`}
                    className={LINK_CLASS}
                    aria-label={`Start a scan of ${target.id}`}
                  >
                    Start scan
                  </Link>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TargetsPage() {
  const targets = useTargets()
  const [adding, setAdding] = useState(false)
  const [created, setCreated] = useState<string | null>(null)

  function openForm() {
    setCreated(null)
    setAdding(true)
  }

  const addButton = !adding && (
    <button type="button" onClick={openForm} className={primaryButtonClass}>
      Add target
    </button>
  )

  return (
    <>
      <PageHeader
        title="Targets"
        description="Repositories that Sentinel can scan."
        actions={addButton || undefined}
      />

      {adding && (
        <AddTargetForm
          onCreated={(target) => {
            setAdding(false)
            setCreated(target.id)
          }}
          onCancel={() => {
            setAdding(false)
          }}
        />
      )}

      <p role="status" aria-live="polite" className="mb-4 text-sm text-muted empty:hidden">
        {created !== null && (
          <>
            Added <span className="font-medium text-fg">{created}</span>.{' '}
            <Link to={`/scans?target=${encodeURIComponent(created)}`} className={LINK_CLASS}>
              Start a scan
            </Link>
          </>
        )}
      </p>

      {targets.isPending ? (
        <LoadingState label="Loading targets…" />
      ) : targets.isError ? (
        <ErrorState
          title="Could not load targets"
          message={targets.error.message}
          onRetry={() => {
            void targets.refetch()
          }}
        />
      ) : targets.data.items.length === 0 ? (
        <EmptyState
          title="No targets yet"
          description="Add a repository so Sentinel can scan it for exposed secrets."
          action={
            adding ? undefined : (
              <button type="button" onClick={openForm} className={buttonClass}>
                Add your first target
              </button>
            )
          }
        />
      ) : (
        <TargetsTable targets={targets.data.items} />
      )}
    </>
  )
}
