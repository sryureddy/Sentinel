import type { ExposureLevel, ScanExecutionStatus } from '../api/types.ts'

export const SCAN_STATUS_LABELS: Record<ScanExecutionStatus, string> = {
  pending: 'Pending',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
}

export const SCAN_STATUS_BADGE_CLASSES: Record<ScanExecutionStatus, string> = {
  pending: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/15 dark:text-slate-300',
  running: 'bg-sky-100 text-sky-800 ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300',
  completed:
    'bg-emerald-100 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300',
  failed: 'bg-red-100 text-red-800 ring-red-600/20 dark:bg-red-500/15 dark:text-red-300',
}

/** Scanners the backend registers (backend/app/scans/configuration.py). */
export const SCANNERS = [{ id: 'git', label: 'Git secrets (Gitleaks)' }] as const

export const EXPOSURE_OPTIONS: { value: ExposureLevel; label: string; hint: string }[] = [
  { value: 'local', label: 'Local', hint: 'Only on developer machines' },
  { value: 'internal', label: 'Internal', hint: 'Visible inside the organization' },
  { value: 'public', label: 'Public', hint: 'Publicly accessible repository' },
]

/** Human-readable duration between two ISO timestamps, e.g. "2m 05s"; null if unknown. */
export function formatDuration(start: string | null, end: string | null): string | null {
  if (start === null || end === null) return null
  const ms = Date.parse(end) - Date.parse(start)
  if (!Number.isFinite(ms) || ms < 0) return null
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${String(seconds)}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${String(minutes)}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${String(Math.floor(minutes / 60))}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** When the scan ended, successfully or not. */
export function scanEndedAt(scan: { completed_at: string | null; failed_at: string | null }) {
  return scan.completed_at ?? scan.failed_at
}
