/** Shared Tailwind class strings for form controls, so pages stay visually consistent. */

const FOCUS = 'focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

export const inputClass = `w-full rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-fg placeholder:text-muted ${FOCUS}`

export const selectClass = `rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-fg ${FOCUS}`

export const buttonClass = `rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-fg hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`

export const primaryButtonClass = `rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS} focus-visible:ring-offset-2`
