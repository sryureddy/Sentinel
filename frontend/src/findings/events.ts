import type { FindingEvent } from '../api/pending.ts'
import { STATUS_LABELS } from './format.ts'

const statusLabel = (status: FindingEvent['from_status']) =>
  status === null ? 'unknown' : STATUS_LABELS[status]

/** One-line, human-readable summary of a history event. */
export function describeEvent(event: FindingEvent): string {
  switch (event.type) {
    case 'status_changed':
      return `Status changed from ${statusLabel(event.from_status)} to ${statusLabel(event.to_status)}`
    case 'owner_changed':
      if (event.to_owner === null) {
        return event.from_owner === null ? 'Owner cleared' : `Owner ${event.from_owner} removed`
      }
      return event.from_owner === null
        ? `Owner set to ${event.to_owner}`
        : `Owner changed from ${event.from_owner} to ${event.to_owner}`
    case 'note_added':
      return 'Note added'
  }
}

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
})

export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date)
}
