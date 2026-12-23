import type { RsvpEvent } from "@event-discovery/db/types";
import { inviteEventState } from "./invite-event";

/** Drops the ones that are over, even when they were also cancelled. */
export function stillToCome(events: readonly RsvpEvent[], now: Date): RsvpEvent[] {
  return events.filter(
    (e) =>
      inviteEventState(
        { status: "scheduled", startsAt: new Date(e.startsAt), endsAt: e.endsAt ? new Date(e.endsAt) : null },
        now,
      ) === "open",
  );
}

/** The label on an event that won't happen as planned, or null when nothing has changed. */
export function changedLabel(status: RsvpEvent["status"]): string | null {
  if (status === "scheduled") return null;
  return { cancelled: "Cancelled", postponed: "Postponed", unlisted: "No longer listed. Check with the venue" }[status];
}
