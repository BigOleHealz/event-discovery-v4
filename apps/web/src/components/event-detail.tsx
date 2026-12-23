"use client";

import { categoryName, categoryColor } from "@event-discovery/db/categories";
import type { EventDetails, EventSummary, RsvpStatus } from "@event-discovery/db/types";
import Link from "next/link";
import { CLOSED_EVENT_NOTICE, formatPlace, inviteEventState } from "@/lib/invite-event";
import { directionsHref, formatPrice, formatWhen } from "./event-format";
import { AddToCalendar, ShareEvent } from "./event-tools";
import { useRsvp } from "./use-rsvp";

const ON = "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600";
const OFF = "hover:bg-neutral-100 dark:hover:bg-neutral-800";
const SMALL = "flex min-h-11 items-center rounded-full border px-4 md:min-h-0 md:rounded md:px-3 md:py-1.5";
const MAIN =
  "flex min-h-12 flex-1 items-center justify-center rounded-xl border px-3 text-base font-semibold md:min-h-0 md:flex-none md:rounded md:py-1.5 md:text-sm md:font-normal";

/**
 * The full description of one event. On phones the main actions stay at the bottom of the sheet.
 * Render with `key={event.id}`. An event from the list shows what it has while the rest loads; it has no
 * status, because lists only hold scheduled ones.
 */
export function EventDetail({
  event,
  loadFailed = false,
  onBack,
  onOpen,
  onRsvpChange,
}: {
  event: EventSummary & Partial<EventDetails>;
  /** The rest of the event could not be loaded. */
  loadFailed?: boolean;
  onBack: () => void;
  /** Opens another date of the same show. */
  onOpen: (e: EventSummary) => void;
  onRsvpChange?: () => void;
}) {
  const rsvp = useRsvp(event.id, onRsvpChange);
  const price = formatPrice(event);
  const venue = { ...event, venueAddress: event.venueAddress ?? null };
  const place = formatPlace(venue);
  const state = inviteEventState(
    {
      status: event.status ?? "scheduled",
      startsAt: new Date(event.startsAt),
      endsAt: event.endsAt ? new Date(event.endsAt) : null,
    },
    new Date(),
  );
  const open = state === "open";

  const rsvpButton = (value: RsvpStatus, label: string, shape: string) => {
    const on = rsvp.status === value;
    return (
      <button
        type="button"
        aria-pressed={on}
        disabled={rsvp.disabled}
        onClick={() => rsvp.toggle(value)}
        className={`${shape} ${on ? ON : OFF}`}
      >
        {on ? `✓ ${label}` : label}
      </button>
    );
  };

  return (
    <article className="flex min-h-full flex-col text-sm" aria-label={event.title} data-testid="event-detail">
      <div className="space-y-3 px-4 pb-4 md:pt-4 md:pb-3">
        <button
          type="button"
          onClick={onBack}
          className="text-xs text-neutral-600 underline max-md:hidden dark:text-neutral-400"
        >
          ← Back to results
        </button>
        {!open && (
          <p className="rounded-xl bg-amber-100 p-3 font-medium text-amber-950 md:rounded dark:bg-amber-950 dark:text-amber-100">
            {CLOSED_EVENT_NOTICE[state]}
          </p>
        )}
        <p className="flex items-center gap-2 text-neutral-600 md:text-xs dark:text-neutral-400">
          <span className="inline-block h-3 w-3 rounded-full" style={{ background: categoryColor(event.categoryId) }} />
          {categoryName(event.categoryId)}
        </p>
        <h2 className="text-xl font-semibold leading-snug break-words md:text-lg">{event.title}</h2>
        <dl className="space-y-1 text-base md:text-sm">
          <div>
            <dt className="sr-only">When</dt>
            <dd className={`font-semibold md:font-normal ${state === "cancelled" ? "line-through" : ""}`}>
              {formatWhen(event.startsAt, event.endsAt)}
            </dd>
          </div>
          <div>
            <dt className="sr-only">Where</dt>
            <dd>
              {place && <span className="block break-words">{place}</span>}
              <a
                href={directionsHref(venue)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center underline md:min-h-0"
              >
                Directions
              </a>
            </dd>
          </div>
          {price && (
            <div>
              <dt className="sr-only">Price</dt>
              <dd>{price}</dd>
            </div>
          )}
        </dl>
        {event.description && (
          <p className="break-words text-neutral-700 dark:text-neutral-300">{event.description}</p>
        )}
        {loadFailed && (
          <p className="text-neutral-600 dark:text-neutral-400">Couldn&apos;t load the full description.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {open && rsvpButton("interested", "Interested", SMALL)}
          {event.url && (
            <a href={event.url} target="_blank" rel="noopener noreferrer" className={`${SMALL} ${OFF}`}>
              Event page
            </a>
          )}
          {open && <AddToCalendar event={event} className={`${SMALL} ${OFF}`} />}
          <ShareEvent event={event} className={`${SMALL} ${OFF}`} />
        </div>
        {event.otherDates && event.otherDates.length > 0 && (
          <section className="pt-1">
            <h3 className="font-semibold">Other dates</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {event.otherDates.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onOpen(e)} className={`${SMALL} ${OFF}`}>
                    {formatWhen(e.startsAt)}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {open && (
        <div className="sticky bottom-0 mt-auto border-t bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mt-0 md:border-0 md:pt-0 dark:bg-neutral-900">
          {rsvp.error && (
            <p role="alert" className="mb-2 text-red-600 dark:text-red-400">
              {rsvp.error}{" "}
              {rsvp.retry && (
                <button type="button" onClick={rsvp.retry} className="min-h-11 px-1 underline md:min-h-0">
                  Try again
                </button>
              )}
            </p>
          )}
          <div className="flex gap-3 md:gap-2">
            {rsvpButton("going", "I'm going", MAIN)}
            <Link
              href={`/invite?eventId=${encodeURIComponent(event.id)}`}
              className={`${MAIN} border-transparent bg-neutral-900 text-white hover:bg-neutral-700 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300`}
            >
              Invite friends
            </Link>
          </div>
        </div>
      )}
    </article>
  );
}
