import { categoryColor } from "@event-discovery/db/categories";
import type { MapEvent } from "@event-discovery/db/types";
import { formatPrice, formatWhen } from "./event-format";

export function EventList({
  events,
  loading,
  error,
  selectedId,
  onSelect,
}: {
  events: MapEvent[];
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  onSelect: (e: MapEvent) => void;
}) {
  return (
    <div>
      {/* On phones the sheet's handle shows the count. */}
      <p
        className={`px-4 py-2 text-xs text-neutral-600 dark:text-neutral-400 ${error ? "" : "max-md:hidden"}`}
        aria-live="polite"
      >
        {error ? <span className="text-red-600 dark:text-red-400">{error}</span> : loading ? "Loading…" : `${events.length} ${events.length === 1 ? "event" : "events"}`}
      </p>
      {!loading && !error && events.length === 0 && (
        <p className="px-4 py-4 text-sm md:pt-0 text-neutral-600 dark:text-neutral-400">No events match. Try widening the filters or moving the map.</p>
      )}
      <ul className="divide-y md:border-t">
        {events.map((e) => {
          const price = formatPrice(e);
          return (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onSelect(e)}
                aria-current={e.id === selectedId}
                data-testid="event-row"
                className={`block w-full px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800 ${e.id === selectedId ? "bg-neutral-100 dark:bg-neutral-800" : ""}`}
              >
                <span className="flex items-start gap-2">
                  <span
                    className="mt-1 inline-block h-3 w-3 shrink-0 rounded-full"
                    style={{ background: categoryColor(e.categoryId) }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{e.title}</span>
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                      {formatWhen(e.startsAt)}
                      {e.venueName ? ` · ${e.venueName}` : ""}
                      {price ? ` · ${price}` : ""}
                    </span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
