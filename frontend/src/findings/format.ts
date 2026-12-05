import type { Finding, FindingStatus, Severity } from '../api/types.ts'

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

/** Severity colors used everywhere a severity is shown (badges, charts, filters). */
export const SEVERITY_BADGE_CLASSES: Record<Severity, string> = {
  critical: 'bg-red-100 text-red-800 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300',
  high: 'bg-orange-100 text-orange-800 ring-orange-600/20 dark:bg-orange-500/15 dark:text-orange-300',
  medium: 'bg-amber-100 text-amber-800 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300',
  low: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300',
}

export const STATUS_LABELS: Record<FindingStatus, string> = {
  discovered: 'Discovered',
  confirmed: 'Confirmed',
  false_positive: 'False positive',
  remediated: 'Remediated',
}

export const STATUS_BADGE_CLASSES: Record<FindingStatus, string> = {
  discovered: 'bg-sky-100 text-sky-800 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300',
  confirmed:
    'bg-violet-100 text-violet-800 ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-300',
  false_positive:
    'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300',
  remediated:
    'bg-emerald-100 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300',
}

/** `path:line`, `path`, or an em dash when the finding has no file location. */
export function formatLocation(finding: Pick<Finding, 'file_path' | 'line_number'>): string {
  if (finding.file_path === null || finding.file_path === '') return '—'
  return finding.line_number === null
    ? finding.file_path
    : `${finding.file_path}:${String(finding.line_number)}`
}

export function formatRiskScore(score: number | null): string {
  return score === null ? '—' : score.toFixed(1)
}

const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function formatDate(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date)
}

/** Solid fills for chart bars, matching the badge colors in both themes. */
export const SEVERITY_BAR_CLASSES: Record<Severity, string> = {
  critical: 'bg-red-500 dark:bg-red-400',
  high: 'bg-orange-500 dark:bg-orange-400',
  medium: 'bg-amber-400 dark:bg-amber-300',
  low: 'bg-slate-400 dark:bg-slate-500',
}

export const STATUS_BAR_CLASSES: Record<FindingStatus, string> = {
  discovered: 'bg-sky-500 dark:bg-sky-400',
  confirmed: 'bg-violet-500 dark:bg-violet-400',
  false_positive: 'bg-slate-400 dark:bg-slate-500',
  remediated: 'bg-emerald-500 dark:bg-emerald-400',
}
