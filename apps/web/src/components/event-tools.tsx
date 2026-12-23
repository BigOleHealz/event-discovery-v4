"use client";

import type { EventDetails, EventSummary } from "@event-discovery/db/types";
import { useState, useSyncExternalStore } from "react";
import { LinkToCopy } from "@/app/invite/copy-link";
import { googleCalendarHref } from "@/lib/calendar";
import { eventPath } from "@/lib/event-path";

const never = () => () => {};
/** False while server rendering. */
const useIsAndroid = () =>
  useSyncExternalStore(
    never,
    () => /Android/i.test(navigator.userAgent),
    () => false,
  );

/** Opens Google Calendar on Android, which has no use for a calendar file, and the calendar app elsewhere. */
export function AddToCalendar({ event, className }: { event: EventSummary & Partial<EventDetails>; className: string }) {
  const android = useIsAndroid();
  return android ? (
    <a
      href={googleCalendarHref(event, new URL(eventPath(event.id), window.location.origin).href)}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      Add to calendar
    </a>
  ) : (
    <a href={`/api/events/${event.id}/calendar`} className={className}>
      Add to calendar
    </a>
  );
}

/** Sends the event's own page. Needs no account, and doesn't count as an invite. */
export function ShareEvent({ event, className }: { event: EventSummary; className: string }) {
  const [copied, setCopied] = useState(false);
  const [linkToCopy, setLinkToCopy] = useState<string | null>(null);

  async function share() {
    const url = new URL(eventPath(event.id), window.location.origin).href;
    try {
      if (navigator.share) return await navigator.share({ title: event.title, url });
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch (e) {
      // Closing the share menu is not an error.
      if (!(e instanceof DOMException && e.name === "AbortError")) setLinkToCopy(url);
    }
  }

  return (
    <>
      <button type="button" onClick={share} className={className}>
        <span aria-live="polite">{copied ? "Link copied" : "Share"}</span>
      </button>
      {linkToCopy && (
        <div className="w-full">
          <LinkToCopy url={linkToCopy} />
        </div>
      )}
    </>
  );
}
