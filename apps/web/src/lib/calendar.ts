import { DEFAULT_TIME_ZONE, type EventDetails } from "@event-discovery/db/types";
import { formatPlace } from "./invite-event";

export type CalendarEvent = Pick<EventDetails, "id" | "title" | "startsAt" | "endsAt" | "venueName"> & {
  venueAddress?: string | null;
  description?: string | null;
};

const HOUR = 3_600_000;

/** When the calendar entry starts and ends, in iCalendar's own notation. */
function times(e: CalendarEvent): { allDay: boolean; start: string; end: string } {
  const start = new Date(e.startsAt);
  const end = e.endsAt ? new Date(e.endsAt) : null;
  // A source that gave only a date is stored as midnight; see `formatTime`.
  if (localTime(start) === "00:00") {
    const last = localDate(end ? new Date(end.getTime() - 1) : start);
    return { allDay: true, start: compactDate(localDate(start)), end: compactDate(nextDay(last)) };
  }
  return { allDay: false, start: utcStamp(start), end: utcStamp(end ?? new Date(start.getTime() + 2 * HOUR)) };
}

/** Opens Google Calendar with the event filled in, for the person to save. */
export function googleCalendarHref(e: CalendarEvent, eventUrl: string): string {
  const { start, end } = times(e);
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${start}/${end}`, details: details(e, eventUrl) });
  const place = formatPlace({ ...e, venueAddress: e.venueAddress ?? null });
  if (place) q.set("location", place);
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** One event as an iCalendar file (RFC 5545), which iPhones, Macs and Outlook open directly. */
export function icsFile(e: CalendarEvent, eventUrl: string, now: Date): string {
  const { allDay, start, end } = times(e);
  const type = allDay ? ";VALUE=DATE" : "";
  const place = formatPlace({ ...e, venueAddress: e.venueAddress ?? null });
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Event Discovery//EN",
    "BEGIN:VEVENT",
    `UID:${e.id}@event-discovery`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART${type}:${start}`,
    `DTEND${type}:${end}`,
    `SUMMARY:${escapeText(e.title)}`,
    ...(place ? [`LOCATION:${escapeText(place)}`] : []),
    `DESCRIPTION:${escapeText(details(e, eventUrl))}`,
    `URL:${eventUrl}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

const details = (e: CalendarEvent, eventUrl: string) => [e.description, eventUrl].filter(Boolean).join("\n\n");

/** "2026-12-22" in the event's time zone. */
const localDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIME_ZONE, dateStyle: "short" }).format(d);
const localTime = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: DEFAULT_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 24 * HOUR).toISOString().slice(0, 10);
const compactDate = (day: string) => day.replaceAll("-", "");
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");

const escapeText = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** Lines may hold 75 bytes; longer ones go on in the next line after a space. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let part = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      parts.push(part);
      part = " ";
      bytes = 1;
    }
    part += char;
    bytes += size;
  }
  return [...parts, part].join("\r\n");
}
