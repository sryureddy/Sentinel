import { useFindingEvents } from '../api/queries.ts'
import { ErrorState } from '../components/ErrorState.tsx'
import { LoadingState } from '../components/LoadingState.tsx'
import { describeEvent, formatDateTime } from './events.ts'

export function ActivityTimeline({ findingId }: { findingId: string }) {
  const events = useFindingEvents(findingId)

  return (
    <section
      aria-labelledby="activity-heading"
      className="rounded-lg border border-border bg-surface p-4"
    >
      <h2 id="activity-heading" className="mb-3 text-sm font-semibold">
        Activity
      </h2>

      {events.isPending ? (
        <LoadingState label="Loading activity…" />
      ) : events.isError ? (
        <ErrorState
          title="Could not load activity"
          message={events.error.message}
          onRetry={() => {
            void events.refetch()
          }}
        />
      ) : events.data.items.length === 0 ? (
        <p className="text-sm text-muted">No activity yet.</p>
      ) : (
        <ol aria-label="Activity" className="space-y-4 border-l border-border pl-4">
          {events.data.items.map((event) => (
            <li key={event.id} className="relative">
              <span
                aria-hidden="true"
                className="absolute top-1.5 -left-[1.3rem] size-2.5 rounded-full border-2 border-surface bg-accent"
              />
              <p className="text-sm font-medium">{describeEvent(event)}</p>
              {event.comment !== null && (
                <p className="mt-1 text-sm whitespace-pre-wrap text-fg">{event.comment}</p>
              )}
              <p className="mt-1 text-xs text-muted">
                {event.actor} ·{' '}
                <time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
