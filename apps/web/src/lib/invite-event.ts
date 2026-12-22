import { DEFAULT_TIME_ZONE } from "@event-discovery/db/types";

/** The public facts about an event that its invite pages show. */
export type InviteEvent = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date | null;
  status: "scheduled" | "cancelled" | "postponed" | "unlisted";
  priceMin: string | null;
  priceMax: string | null;
  venueName: string | null;
  venueAddress: string | null;
  venueCity: string | null;
  lat: number;
  lng: number;
};

export type InviteEventState = "open" | "over" | "cancelled" | "postponed" | "unlisted";

const HOUR = 3_600_000;

/** Whether people can still say they are going. */
export function inviteEventState(e: Pick<InviteEvent, "status" | "startsAt" | "endsAt">, now: Date): InviteEventState {
  if (e.status !== "scheduled") return e.status;
  if (e.endsAt) return e.endsAt < now ? "over" : "open";
  // Many sources give no end time, and some give only a date, stored as midnight. So an event
  // without an end stays open for the rest of its day, and at least 6 hours for late starts.
  const dayPassed = localDay(e.startsAt) < localDay(now);
  return dayPassed && now.getTime() - e.startsAt.getTime() > 6 * HOUR ? "over" : "open";
}

export const CLOSED_EVENT_NOTICE: Record<Exclude<InviteEventState, "open">, string> = {
  over: "This event is over.",
  cancelled: "This event was cancelled.",
  postponed: "This event was postponed, and there is no new date yet.",
  unlisted: "This event is no longer listed. It may have moved or been cancelled, so check with the venue.",
};

/** "2026-12-22" in the launch city's time zone, so days compare as text. */
function localDay(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIME_ZONE, dateStyle: "short" }).format(d);
}

/**
 * "Today, 4:00 PM" or "Sat, Dec 26, 4:00 PM". Always in the event's local time:
 * these pages render on the server, whose own zone is UTC.
 */
export function formatInviteWhen(startsAt: Date, now: Date): string {
  const time = startsAt.toLocaleTimeString("en-US", { timeZone: DEFAULT_TIME_ZONE, hour: "numeric", minute: "2-digit" });
  if (localDay(startsAt) === localDay(now)) return `Today, ${time}`;
  const date = startsAt.toLocaleDateString("en-US", {
    timeZone: DEFAULT_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `${date}, ${time}`;
}

/** "LOVE Park, 1599 John F Kennedy Blvd", or null when the venue is unknown. */
export function formatPlace(e: Pick<InviteEvent, "venueName" | "venueAddress">): string | null {
  return [e.venueName, e.venueAddress].filter(Boolean).join(", ") || null;
}

/** Opens the maps app on a phone and Google Maps elsewhere. A plain link, so it uses no paid API. */
export function mapsHref(e: Pick<InviteEvent, "venueName" | "venueAddress" | "venueCity" | "lat" | "lng">): string {
  const { venueAddress: address, venueCity: city } = e;
  const query = address
    ? [e.venueName, address, city && !address.includes(city) ? city : null].filter(Boolean).join(", ")
    : `${e.lat},${e.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
