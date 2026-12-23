import { DEFAULT_TIME_ZONE, type EventDetails, type MapEvent } from "@event-discovery/db/types";

export function formatCount(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "event" : "events"}`;
}

export const SITE_TITLE = "Event Discovery";

/** An event's name as shown in the browser tab and link previews. */
export function eventTitle(e: { title: string; status?: EventDetails["status"] }): string {
  if (!e.status || e.status === "scheduled") return e.title;
  return `${e.title} (${e.status === "unlisted" ? "no longer listed" : e.status})`;
}

export function formatPrice(e: Pick<MapEvent, "priceMin" | "priceMax">): string | null {
  if (e.priceMin == null) return null;
  const min = Number(e.priceMin);
  const max = e.priceMax == null ? min : Number(e.priceMax);
  if (max === 0) return "Free";
  const fmt = (n: number) => `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;
  return min === max ? fmt(min) : `${fmt(min)}–${fmt(max)}`;
}

/** The local start time, or "time not listed" for a source that gave only a date, which is stored as midnight. */
export function formatTime(startsAt: Date): string {
  const time = startsAt.toLocaleTimeString("en-US", { timeZone: DEFAULT_TIME_ZONE, hour: "numeric", minute: "2-digit" });
  return time === "12:00 AM" ? "time not listed" : time;
}

/** In the event's local time, so the server and every visitor show the same thing. */
export function formatWhen(iso: string): string {
  const startsAt = new Date(iso);
  const date = startsAt.toLocaleDateString("en-US", { timeZone: DEFAULT_TIME_ZONE, weekday: "short", month: "short", day: "numeric" });
  return `${date}, ${formatTime(startsAt)}`;
}

/** "Jan 14". */
export function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: DEFAULT_TIME_ZONE, month: "short", day: "numeric" });
}

/** Opens the maps app on a phone and Google Maps elsewhere. A plain link, so it uses no paid API. */
export function directionsHref(e: Pick<MapEvent, "venueName" | "venueAddress" | "lat" | "lng">): string {
  const to = e.venueAddress ? [e.venueName, e.venueAddress].filter(Boolean).join(", ") : `${e.lat},${e.lng}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`;
}
