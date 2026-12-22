import { categoryName, categoryColor } from "@event-discovery/db/categories";
import type { EventSummary, MapEvent } from "@event-discovery/db/types";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPrice, formatWhen } from "./event-format";
import { RsvpButtons } from "./rsvp-buttons";

/** Loads what the search leaves out. "For you" picks already have it. */
function useFullEvent(event: EventSummary | MapEvent) {
  const [full, setFull] = useState<MapEvent | null>("description" in event ? event : null);
  const [failed, setFailed] = useState(false);
  const missing = full === null;
  useEffect(() => {
    if (!missing) return;
    const ctrl = new AbortController();
    fetch(`/api/events/${event.id}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Event failed to load (${res.status})`);
        setFull((await res.json()) as MapEvent);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [event.id, missing]);
  return { full, failed };
}

/** The full description of one event, shown after clicking a pin or a list row. Give it a `key` of the event id. */
export function EventDetail({
  event,
  onBack,
  onRsvpChange,
}: {
  event: EventSummary | MapEvent;
  onBack: () => void;
  onRsvpChange?: () => void;
}) {
  const { full, failed } = useFullEvent(event);
  const price = formatPrice(event);
  return (
    <article className="space-y-3 p-4 text-sm" aria-label={event.title} data-testid="event-detail">
      <button type="button" onClick={onBack} className="min-h-11 text-sm text-neutral-600 underline max-md:-my-2 md:min-h-0 md:text-xs dark:text-neutral-400">
        ← Back to results
      </button>
      <p className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
        <span className="inline-block h-3 w-3 rounded-full" style={{ background: categoryColor(event.categoryId) }} />
        {categoryName(event.categoryId)}
      </p>
      <h2 className="text-lg font-semibold leading-snug">{event.title}</h2>
      <dl className="space-y-1">
        <div>
          <dt className="sr-only">When</dt>
          <dd>{formatWhen(event.startsAt)}</dd>
        </div>
        {event.venueName && (
          <div>
            <dt className="sr-only">Where</dt>
            <dd>
              {event.venueName}
              {full?.venueAddress ? `, ${full.venueAddress}` : ""}
            </dd>
          </div>
        )}
        {price && (
          <div>
            <dt className="sr-only">Price</dt>
            <dd>{price}</dd>
          </div>
        )}
      </dl>
      {full?.description && <p className="text-neutral-700 dark:text-neutral-300">{full.description}</p>}
      {failed && <p className="text-neutral-600 dark:text-neutral-400">Couldn&apos;t load the full description.</p>}
      <RsvpButtons key={event.id} eventId={event.id} onChange={onRsvpChange} />
      <div className="flex flex-wrap gap-2 pt-1">
        {full?.url && (
          <a
            href={full.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center rounded border px-4 md:min-h-0 md:px-3 md:py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 dark:hover:bg-neutral-800"
          >
            Event page
          </a>
        )}
        <Link
          href={`/invite?eventId=${encodeURIComponent(event.id)}`}
          className="flex min-h-11 items-center rounded bg-neutral-900 px-4 md:min-h-0 md:px-3 md:py-1.5 text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          Invite friends
        </Link>
      </div>
    </article>
  );
}
