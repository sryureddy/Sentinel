import type { FindingStatus, ScanExecutionStatus, Severity } from '../api/types.ts'
import {
  SEVERITY_BADGE_CLASSES,
  SEVERITY_LABELS,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
} from '../findings/format.ts'
import { SCAN_STATUS_BADGE_CLASSES, SCAN_STATUS_LABELS } from '../scans/format.ts'

const BASE =
  'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset'

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`${BASE} ${SEVERITY_BADGE_CLASSES[severity]}`}>
      {SEVERITY_LABELS[severity]}
    </span>
  )
}

export function StatusBadge({ status }: { status: FindingStatus }) {
  return <span className={`${BASE} ${STATUS_BADGE_CLASSES[status]}`}>{STATUS_LABELS[status]}</span>
}

export function ScanStatusBadge({ status }: { status: ScanExecutionStatus }) {
  return (
    <span className={`${BASE} ${SCAN_STATUS_BADGE_CLASSES[status]}`}>
      {status === 'running' && (
        <span
          aria-hidden="true"
          className="mr-1.5 size-1.5 animate-pulse rounded-full bg-current"
        />
      )}
      {SCAN_STATUS_LABELS[status]}
    </span>
  )
}
