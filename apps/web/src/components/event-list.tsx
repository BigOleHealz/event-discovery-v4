"use client";

import { categoryColor } from "@event-discovery/db/categories";
import type { EventSummary } from "@event-discovery/db/types";
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formatCount, formatPrice, formatWhen } from "./event-format";

/** Rows drawn at first, and added each time the visitor nears the end of the list. */
const PAGE_ROWS = 50;

export function EventList({
  events,
  total,
  loading,
  error,
  onRetry,
  selectedId,
  onSelect,
  empty = "No events match. Try widening the filters or moving the map.",
}: {
  events: EventSummary[];
  /** How many events match, which is more than `events` holds when the search hit its limit. */
  total: number;
  loading: boolean;
  error: string | null;
  /** Runs a failed search again. */
  onRetry?: () => void;
  selectedId: string | null;
  onSelect: (e: EventSummary) => void;
  /** Shown when nothing matches. */
  empty?: ReactNode;
}) {
  // The caller's handler changes with its state; a steady one lets the rows skip those renders.
  const latestOnSelect = useRef(onSelect);
  useEffect(() => {
    latestOnSelect.current = onSelect;
  });
  const select = useCallback((e: EventSummary) => latestOnSelect.current(e), []);

  // Every event is already loaded, but drawing thousands of rows at once is slow on phones.
  const [rows, setRows] = useState(PAGE_ROWS);
  const endRef = useRef<HTMLDivElement>(null);
  const hasMore = rows < events.length;
  useEffect(() => {
    const end = endRef.current;
    if (!end || !hasMore) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setRows((n) => n + PAGE_ROWS);
    });
    observer.observe(end);
    return () => observer.disconnect();
    // Observing again after each page reports at once if the end is still in view.
  }, [rows, hasMore]);

  return (
    <div className="relative">
      {/* On phones the sheet's handle shows the count. */}
      <p
        className={`px-4 py-2 text-xs text-neutral-600 dark:text-neutral-400 ${error ? "" : "max-md:hidden"}`}
        aria-live="polite"
      >
        {error ? (
          <span className="text-sm text-red-600 dark:text-red-400">{error}</span>
        ) : loading ? "Loading…" : formatCount(total)}
      </p>
      {error && onRetry && (
        <button type="button" onClick={onRetry} className="mx-4 min-h-11 rounded-full border px-4 text-sm font-medium md:min-h-8 md:text-xs">
          Try again
        </button>
      )}
      {!loading && !error && events.length === 0 && (
        <div className="px-4 py-4 text-sm md:pt-0 text-neutral-600 dark:text-neutral-400">{empty}</div>
      )}
      {!loading && !error && total > events.length && (
        <p className="px-4 py-2 text-sm md:pt-0 text-neutral-600 dark:text-neutral-400">
          Showing the first {events.length.toLocaleString("en-US")} of {total.toLocaleString("en-US")}. Zoom in or filter to see the rest.
        </p>
      )}
      <ul className="divide-y md:border-t">
        {events.slice(0, rows).map((e) => (
          <EventRow key={e.id} event={e} selected={e.id === selectedId} onSelect={select} />
        ))}
      </ul>
      {/* Reaches up over the last rows, so more are drawn before the visitor gets to the end. */}
      {hasMore && <div ref={endRef} aria-hidden className="pointer-events-none absolute bottom-0 h-[800px] w-px" />}
    </div>
  );
}

const EventRow = memo(function EventRow({
  event: e,
  selected,
  onSelect,
}: {
  event: EventSummary;
  selected: boolean;
  onSelect: (e: EventSummary) => void;
}) {
  const price = formatPrice(e);
  return (
    // The browser skips layout for rows that are off screen.
    <li className="[contain-intrinsic-size:auto_61px] [content-visibility:auto]">
      <button
        type="button"
        onClick={() => onSelect(e)}
        aria-current={selected}
        data-testid="event-row"
        className={`block w-full px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800 ${selected ? "bg-neutral-100 dark:bg-neutral-800" : ""}`}
      >
        <span className="flex items-start gap-2">
          <span
            className="mt-1 inline-block h-3 w-3 shrink-0 rounded-full"
            style={{ background: categoryColor(e.categoryId) }}
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{e.title}</span>
            <span className="block text-xs text-neutral-600 dark:text-neutral-400">
              {formatWhen(e.startsAt, e.endsAt)}
              {e.venueName ? ` · ${e.venueName}` : ""}
              {price ? ` · ${price}` : ""}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
});
