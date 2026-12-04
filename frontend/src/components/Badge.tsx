import type { FindingStatus, Severity } from '../api/types.ts'
import {
  SEVERITY_BADGE_CLASSES,
  SEVERITY_LABELS,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
} from '../findings/format.ts'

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
