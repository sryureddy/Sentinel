import { useId, useState, type ReactNode, type SyntheticEvent } from 'react'

import type { ApiError } from '../api/errors.ts'
import {
  COMMENT_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  OWNER_MAX_LENGTH,
  useAddFindingNote,
  useChangeFindingOwner,
  useChangeFindingStatus,
  type FindingDetailView,
} from '../api/pending.ts'
import type { FindingStatus } from '../api/types.ts'
import { buttonClass, inputClass, primaryButtonClass, selectClass } from '../components/styles.ts'
import { STATUS_LABELS } from './format.ts'

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="rounded-lg border border-border bg-surface p-4">
      <h2 id={id} className="mb-3 text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** Error from a failed change, including the backend's message for 409 conflicts. */
function ActionError({ error, field }: { error: ApiError | null; field?: string }) {
  if (error === null) return null
  const message = (field !== undefined ? error.fieldError(field) : undefined) ?? error.message
  return (
    <p role="alert" className="mt-2 text-sm text-danger">
      {message}
    </p>
  )
}

function Success({ message }: { message: string | null }) {
  return (
    <p role="status" aria-live="polite" className="mt-2 text-sm text-muted">
      {message}
    </p>
  )
}

export function StatusForm({ finding }: { finding: FindingDetailView }) {
  const mutation = useChangeFindingStatus(finding.id)
  const [status, setStatus] = useState<FindingStatus | ''>('')
  const [comment, setComment] = useState('')
  const [success, setSuccess] = useState<string | null>(null)
  const commentId = useId()
  const options = finding.allowed_transitions

  if (options === null) {
    return (
      <Section title="Status">
        <p className="text-sm text-muted">Status changes are not available yet.</p>
      </Section>
    )
  }

  if (options.length === 0) {
    return (
      <Section title="Status">
        <p className="text-sm text-muted">
          {STATUS_LABELS[finding.status]} is a final status; no further changes are possible.
        </p>
        <Success message={success} />
      </Section>
    )
  }

  function submit(event: SyntheticEvent) {
    event.preventDefault()
    if (status === '') return
    setSuccess(null)
    const trimmed = comment.trim()
    mutation.mutate(
      { status, comment: trimmed === '' ? null : trimmed },
      {
        onSuccess: (updated) => {
          setStatus('')
          setComment('')
          setSuccess(`Status changed to ${STATUS_LABELS[updated.status]}.`)
        },
      },
    )
  }

  return (
    <Section title="Status">
      <form onSubmit={submit} className="space-y-3">
        <label className="flex flex-col gap-1 text-sm">
          New status
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as FindingStatus | '')
            }}
            className={selectClass}
          >
            <option value="">Choose a status…</option>
            {options.map((option) => (
              <option key={option} value={option}>
                {STATUS_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor={commentId}>Comment (optional)</label>
          <textarea
            id={commentId}
            value={comment}
            maxLength={COMMENT_MAX_LENGTH}
            rows={2}
            onChange={(event) => {
              setComment(event.target.value)
            }}
            className={inputClass}
          />
        </div>
        <button
          type="submit"
          disabled={status === '' || mutation.isPending}
          className={primaryButtonClass}
        >
          {mutation.isPending ? 'Updating…' : 'Update status'}
        </button>
        <ActionError error={mutation.error} field="status" />
        <Success message={success} />
      </form>
    </Section>
  )
}

export function OwnerForm({ finding }: { finding: FindingDetailView }) {
  const mutation = useChangeFindingOwner(finding.id)
  const [draft, setDraft] = useState(finding.owner ?? '')
  const [success, setSuccess] = useState<string | null>(null)
  const unchanged = draft.trim() === (finding.owner ?? '')

  function save(owner: string | null) {
    setSuccess(null)
    mutation.mutate(
      { owner },
      {
        onSuccess: (updated) => {
          setDraft(updated.owner ?? '')
          setSuccess(updated.owner === null ? 'Owner cleared.' : `Owner set to ${updated.owner}.`)
        },
      },
    )
  }

  return (
    <Section title="Owner">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const owner = draft.trim()
          save(owner === '' ? null : owner)
        }}
        className="space-y-3"
      >
        <label className="flex flex-col gap-1 text-sm">
          Owner
          <input
            value={draft}
            maxLength={OWNER_MAX_LENGTH}
            placeholder="Team or person responsible"
            onChange={(event) => {
              setDraft(event.target.value)
            }}
            className={inputClass}
          />
        </label>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={unchanged || mutation.isPending}
            className={primaryButtonClass}
          >
            Save owner
          </button>
          {finding.owner !== null && (
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => {
                save(null)
              }}
              className={buttonClass}
            >
              Clear owner
            </button>
          )}
        </div>
        <ActionError error={mutation.error} field="owner" />
        <Success message={success} />
      </form>
    </Section>
  )
}

export function NoteForm({ finding }: { finding: FindingDetailView }) {
  const mutation = useAddFindingNote(finding.id)
  const [note, setNote] = useState('')
  const [success, setSuccess] = useState<string | null>(null)
  const noteId = useId()

  return (
    <Section title="Remediation notes">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          setSuccess(null)
          mutation.mutate(
            { note: note.trim() },
            {
              onSuccess: () => {
                setNote('')
                setSuccess('Note added.')
              },
            },
          )
        }}
        className="space-y-3"
      >
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor={noteId}>Add a note</label>
          <textarea
            id={noteId}
            value={note}
            maxLength={NOTE_MAX_LENGTH}
            rows={3}
            placeholder="What was done or is planned to remediate this finding"
            onChange={(event) => {
              setNote(event.target.value)
            }}
            className={inputClass}
          />
          <span className="self-end text-xs text-muted">
            {note.length}/{NOTE_MAX_LENGTH}
          </span>
        </div>
        <button
          type="submit"
          disabled={note.trim() === '' || mutation.isPending}
          className={primaryButtonClass}
        >
          Add note
        </button>
        <ActionError error={mutation.error} field="note" />
        <Success message={success} />
      </form>
    </Section>
  )
}
