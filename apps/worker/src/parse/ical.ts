import ICAL from "ical.js";
import { zonedTimeToUtc } from "../lib/time";

export type IcalOccurrence = {
  uid: string;
  /** UID plus the occurrence start, so each repeat of a recurring event is distinct. */
  occurrenceId: string;
  summary: string;
  description?: string;
  location?: string;
  url?: string;
  start: Date;
  end?: Date;
  allDay: boolean;
  cancelled: boolean;
};

const MAX_OCCURRENCES_PER_EVENT = 500;

/**
 * Parse an iCalendar feed and expand recurring events into occurrences that start
 * inside [from, until). Handles VTIMEZONE, RRULE/RDATE/EXDATE and RECURRENCE-ID
 * overrides (via ical.js).
 */
export function parseIcal(text: string, from: Date, until: Date): IcalOccurrence[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);

  const vevents = root.getAllSubcomponents("vevent");
  const events = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const v of vevents) {
    const e = new ICAL.Event(v);
    if (e.isRecurrenceException()) exceptions.push(e);
    else events.set(e.uid, e);
  }
  for (const ex of exceptions) events.get(ex.uid)?.relateException(ex);

  const out: IcalOccurrence[] = [];
  for (const e of events.values()) {
    if (!e.startDate) continue;
    if (!e.isRecurring()) {
      const start = e.startDate.toJSDate();
      const end = e.endDate?.toJSDate();
      if ((end ?? start) >= from && start < until) out.push(toOccurrence(e, e, e.startDate, e.endDate));
      continue;
    }
    const it = e.iterator();
    for (let i = 0, next = it.next(); next && i < 5000; i++, next = it.next()) {
      const details = e.getOccurrenceDetails(next);
      const start = details.startDate.toJSDate();
      if (start >= until) break;
      if (details.endDate.toJSDate() < from) continue;
      out.push(toOccurrence(e, details.item, details.startDate, details.endDate));
      if (out.length > MAX_OCCURRENCES_PER_EVENT * events.size) break;
    }
  }
  return out;
}

function toOccurrence(master: ICAL.Event, item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | undefined): IcalOccurrence {
  const status = String(item.component.getFirstPropertyValue("status") ?? "").toUpperCase();
  const url = item.component.getFirstPropertyValue("url");
  const allDay = start.isDate;
  return {
    uid: master.uid,
    occurrenceId: `${master.uid}@${start.toJSDate().toISOString()}`,
    summary: (item.summary ?? "").trim(),
    description: item.description?.trim() || undefined,
    location: item.location?.trim() || undefined,
    url: typeof url === "string" ? url : undefined,
    start: allDay ? floatingDate(start) : start.toJSDate(),
    end: end ? (allDay ? floatingDate(end) : end.toJSDate()) : undefined,
    allDay,
    cancelled: status === "CANCELLED",
  };
}

/** All-day dates have no zone; anchor them at midnight in `DEFAULT_TZ`. */
function floatingDate(t: ICAL.Time): Date {
  return zonedTimeToUtc(t.year, t.month, t.day);
}
