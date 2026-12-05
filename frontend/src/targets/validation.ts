/**
 * Client-side checks for repository targets, mirroring the backend rules in
 * backend/app/targets/models.py so most mistakes are caught before submitting. The backend
 * remains the authority: its 422 field errors are shown as well.
 */
import type { RepositoryProvider, RepositoryTarget } from '../api/types.ts'

export const PROVIDERS = [
  'github',
  'gitlab',
  'bitbucket',
  'generic_git',
] as const satisfies RepositoryProvider[]

export const PROVIDER_LABELS: Record<RepositoryProvider, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  generic_git: 'Generic Git',
}

const TARGET_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const REMOTE_SCHEMES = new Set(['https', 'http', 'ssh', 'git'])
const SCP_LIKE_PATTERN = /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9.-]+:(?<path>.+)$/
// eslint-disable-next-line no-control-regex -- control characters are exactly what is rejected
const CONTROL_CHARS = /[\x00-\x1f\x7f]/
// eslint-disable-next-line no-control-regex -- control characters are exactly what is rejected
const INVALID_BRANCH_CHARS = /[\x00-\x20\x7f~^:?*[\\]/

export interface TargetFormValues {
  id: string
  provider: RepositoryProvider | ''
  url: string
  defaultBranch: string
}

export type TargetField = 'id' | 'provider' | 'url' | 'default_branch'
export type TargetErrors = Partial<Record<TargetField, string>>

export function isLocalLocation(value: string): boolean {
  return (
    value.toLowerCase().startsWith('file://') ||
    value.startsWith('/') ||
    /^[A-Za-z]:[\\/]/.test(value) ||
    value.startsWith('\\\\')
  )
}

export function validateTargetId(value: string): string | undefined {
  if (value === '') return 'Enter an ID.'
  if (!TARGET_ID_PATTERN.test(value)) {
    return 'Use up to 128 letters, digits, ".", "_" or "-", starting with a letter or digit.'
  }
  return undefined
}

export function validateRepositoryLocation(value: string): string | undefined {
  if (value === '') return 'Enter a repository URL or path.'
  if (CONTROL_CHARS.test(value)) return 'The location must not contain control characters.'

  if (isLocalLocation(value)) {
    if (value.toLowerCase().startsWith('file://') && value.length <= 'file://'.length) {
      return 'A file URL must include a path.'
    }
    return undefined
  }

  if (/\s/.test(value)) return 'A repository URL must not contain spaces.'

  if (value.includes('://')) {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      return 'Enter a valid repository URL.'
    }
    const scheme = url.protocol.replace(/:$/, '').toLowerCase()
    if (!REMOTE_SCHEMES.has(scheme)) return 'Use an https, http, ssh or git URL.'
    if (url.hostname === '') return 'The URL must include a host.'
    if (url.password !== '' || ((scheme === 'https' || scheme === 'http') && url.username !== '')) {
      return 'Do not include credentials or tokens in the URL.'
    }
    if (url.pathname.replace(/\//g, '') === '') return 'The URL must include a repository path.'
    if (url.search !== '' || url.hash !== '') {
      return 'The URL must not contain a query string or fragment.'
    }
    return undefined
  }

  const match = SCP_LIKE_PATTERN.exec(value)
  if (match === null) {
    return 'Enter a URL (https://…), an SSH address (git@host:org/repo) or an absolute path.'
  }
  if (match.groups?.path?.includes('@')) return 'Do not include credentials or tokens in the URL.'
  return undefined
}

export function validateBranch(value: string): string | undefined {
  if (value === '') return undefined // optional
  if (value.length > 255) return 'A branch name must be at most 255 characters.'
  if (INVALID_BRANCH_CHARS.test(value)) return 'The branch name contains invalid characters.'
  if (
    /^[-/.]/.test(value) ||
    /[/.]$/.test(value) ||
    value.endsWith('.lock') ||
    value.includes('..') ||
    value.includes('//') ||
    value.includes('@{') ||
    value === '@'
  ) {
    return 'Enter a valid Git branch name.'
  }
  return undefined
}

/** Validate the form; values are trimmed like the backend does. */
export function validateTarget(values: TargetFormValues): TargetErrors {
  const errors: TargetErrors = {}
  const id = validateTargetId(values.id.trim())
  const url = validateRepositoryLocation(values.url.trim())
  const branch = validateBranch(values.defaultBranch.trim())
  if (id !== undefined) errors.id = id
  if (values.provider === '') errors.provider = 'Choose a provider.'
  if (url !== undefined) errors.url = url
  if (branch !== undefined) errors.default_branch = branch
  return errors
}

export function hasErrors(errors: TargetErrors): boolean {
  return Object.keys(errors).length > 0
}

/** Request body for a valid form. A blank branch is sent as null (it is optional). */
export function toRepositoryTarget(values: TargetFormValues): RepositoryTarget {
  const branch = values.defaultBranch.trim()
  return {
    id: values.id.trim(),
    provider: values.provider as RepositoryProvider,
    url: values.url.trim(),
    default_branch: branch === '' ? null : branch,
  }
}
