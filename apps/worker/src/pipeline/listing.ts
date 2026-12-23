import { normalizeTitle } from "../lib/text";

const CLOSURES = [
  // "Closed", "Closed for Holiday", "We're closed on Christmas Day", but not the band "Closed Casket Activities".
  /^(we(['’]| a)re )?closed( (for|on|until) .+)?[.!]?$/i,
  /^((we(['’]| a)re )?closed for (a )?)?private (event|party|function|rental|booking)s?[.!]?$/i,
];

/** Whether a listing only says that the venue is shut or privately booked. Some venues put those in their calendars. */
export function isClosure(title: string): boolean {
  return CLOSURES.some((re) => re.test(title.trim()));
}

/** Labels a venue's own template puts before the name, which say nothing about the show. */
const LABEL = /^(special event|show title)\s*:\s*/i;
const PRESENTS = /^([^:]{2,60}?) presents\s*:\s*/i;

/** Drops "Special Event:", "Show Title:" and the venue's own "<Venue> Presents:" from the start of a title. */
export function tidyTitle(title: string, venueName: string): string {
  const presenter = PRESENTS.exec(title)?.[1];
  const byVenue = presenter && ` ${normalizeTitle(venueName)} `.startsWith(` ${normalizeTitle(presenter)} `);
  return title.replace(byVenue ? PRESENTS : LABEL, "") || title;
}
