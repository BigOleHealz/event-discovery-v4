import type { RsvpStatus } from "@event-discovery/db/types";

const KEY = "pendingRsvp";
const MAX_AGE_MS = 15 * 60 * 1000;

type Pending = { eventId: string; status: RsvpStatus; at: number };

/**
 * Remembers the answer a signed-out visitor tapped, to save it when they come back from signing in.
 * Kept in this tab rather than in the address, so that a link can't RSVP for whoever opens it.
 */
export function rememberRsvp(eventId: string, status: RsvpStatus) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ eventId, status, at: Date.now() } satisfies Pending));
  } catch {
    // Storage is blocked: the visitor taps again after signing in.
  }
}

/** Returns the remembered answer for this event, if it is recent, and forgets it. */
export function takePendingRsvp(eventId: string): RsvpStatus | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const pending = raw ? (JSON.parse(raw) as Pending) : null;
    return pending?.eventId === eventId && Date.now() - pending.at < MAX_AGE_MS ? pending.status : null;
  } catch {
    return null;
  }
}
