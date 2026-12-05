import { useId, useState, type ReactNode, type SyntheticEvent } from 'react'

import type { ApiError } from '../api/errors.ts'
import { useRegisterTarget } from '../api/queries.ts'
import type { RepositoryProvider, RepositoryTarget } from '../api/types.ts'
import { buttonClass, inputClass, primaryButtonClass, selectClass } from '../components/styles.ts'
import {
  hasErrors,
  PROVIDER_LABELS,
  PROVIDERS,
  toRepositoryTarget,
  validateTarget,
  type TargetErrors,
  type TargetField,
  type TargetFormValues,
} from './validation.ts'

const EMPTY: TargetFormValues = { id: '', provider: '', url: '', defaultBranch: '' }

/** Field errors from the API, with a 409 shown on the ID field. */
function serverErrors(error: ApiError | null): TargetErrors {
  if (error === null) return {}
  if (error.kind === 'conflict') return { id: 'A target with this ID already exists.' }
  const errors: TargetErrors = {}
  for (const field of ['id', 'provider', 'url', 'default_branch'] as const) {
    const message = error.fieldError(field)
    if (message !== undefined) errors[field] = message
  }
  return errors
}

interface FieldProps {
  label: string
  hint?: string
  error: string | undefined
  children: (props: {
    id: string
    'aria-invalid': boolean
    'aria-describedby'?: string
  }) => ReactNode
}

function Field({ label, hint, error, children }: FieldProps) {
  const id = useId()
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ')
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': error !== undefined,
        ...(describedBy !== '' ? { 'aria-describedby': describedBy } : {}),
      })}
      {hint !== undefined && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={`${id}-error`} className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

interface AddTargetFormProps {
  onCreated: (target: RepositoryTarget) => void
  onCancel: () => void
}

export function AddTargetForm({ onCreated, onCancel }: AddTargetFormProps) {
  const mutation = useRegisterTarget()
  const [values, setValues] = useState<TargetFormValues>(EMPTY)
  const [submitted, setSubmitted] = useState(false)

  // After the first submit, client errors update as the user types.
  const clientErrors = submitted ? validateTarget(values) : {}
  const apiErrors = serverErrors(mutation.error)
  const errorFor = (field: TargetField) => clientErrors[field] ?? apiErrors[field]
  const otherError =
    mutation.error !== null &&
    mutation.error.kind !== 'conflict' &&
    mutation.error.fieldErrors.length === 0
      ? mutation.error.message
      : null

  function update(changes: Partial<TargetFormValues>) {
    setValues((current) => ({ ...current, ...changes }))
    if (mutation.error !== null) mutation.reset()
  }

  function submit(event: SyntheticEvent) {
    event.preventDefault()
    setSubmitted(true)
    if (hasErrors(validateTarget(values))) return
    mutation.mutate(toRepositoryTarget(values), {
      onSuccess: (target) => {
        onCreated(target)
      },
    })
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label="Add target"
      className="mb-6 space-y-4 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="text-sm font-semibold">Add a repository target</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="ID"
          hint="Letters, digits, '.', '_' or '-'. Used to reference the target in scans."
          error={errorFor('id')}
        >
          {(props) => (
            <input
              {...props}
              value={values.id}
              placeholder="payments-service"
              autoComplete="off"
              onChange={(event) => {
                update({ id: event.target.value })
              }}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Provider" error={errorFor('provider')}>
          {(props) => (
            <select
              {...props}
              value={values.provider}
              onChange={(event) => {
                update({ provider: event.target.value as RepositoryProvider | '' })
              }}
              className={`${selectClass} w-full`}
            >
              <option value="">Choose a provider…</option>
              {PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {PROVIDER_LABELS[provider]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="Repository URL or path"
          hint="https://…, git@host:org/repo.git, or an absolute local path. Never include tokens."
          error={errorFor('url')}
        >
          {(props) => (
            <input
              {...props}
              value={values.url}
              placeholder="https://github.com/acme/payments-service.git"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                update({ url: event.target.value })
              }}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Default branch (optional)" error={errorFor('default_branch')}>
          {(props) => (
            <input
              {...props}
              value={values.defaultBranch}
              placeholder="main"
              autoComplete="off"
              onChange={(event) => {
                update({ defaultBranch: event.target.value })
              }}
              className={inputClass}
            />
          )}
        </Field>
      </div>

      {otherError !== null && (
        <p role="alert" className="text-sm text-danger">
          {otherError}
        </p>
      )}

      <div className="flex gap-2">
        <button type="submit" disabled={mutation.isPending} className={primaryButtonClass}>
          {mutation.isPending ? 'Adding…' : 'Add target'}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass}>
          Cancel
        </button>
      </div>
    </form>
  )
}
