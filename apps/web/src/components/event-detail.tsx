import { categoryName, categoryColor } from "@event-discovery/db/categories";
import type { MapEvent } from "@event-discovery/db/types";
import Link from "next/link";
import { formatPrice, formatWhen } from "./event-format";
import { RsvpButtons } from "./rsvp-buttons";

/** The full description of one event, shown after clicking a pin or a list row. */
export function EventDetail({
  event,
  onBack,
  onRsvpChange,
}: {
  event: MapEvent;
  onBack: () => void;
  onRsvpChange?: () => void;
}) {
  const price = formatPrice(event);
  return (
    <article className="space-y-3 p-4 text-sm" aria-label={event.title} data-testid="event-detail">
      <button type="button" onClick={onBack} className="text-xs text-neutral-600 dark:text-neutral-400 underline">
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
              {event.venueAddress ? `, ${event.venueAddress}` : ""}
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
      {event.description && <p className="text-neutral-700 dark:text-neutral-300">{event.description}</p>}
      <RsvpButtons key={event.id} eventId={event.id} onChange={onRsvpChange} />
      <div className="flex flex-wrap gap-2 pt-1">
        {event.url && (
          <a
            href={event.url}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded border px-3 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 dark:hover:bg-neutral-800"
          >
            Event page
          </a>
        )}
        <Link
          href={`/invite?eventId=${encodeURIComponent(event.id)}`}
          className="rounded bg-neutral-900 px-3 py-1.5 text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
        >
          Invite friends
        </Link>
      </div>
    </article>
  );
}
