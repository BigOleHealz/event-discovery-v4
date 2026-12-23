import { describe, expect, it } from "vitest";
import { googleCalendarHref, icsFile, type CalendarEvent } from "./calendar";

const URL_ = "https://example.test/events/1";
const NOW = new Date("2026-12-22T12:00:00Z");
const show: CalendarEvent = {
  id: "1",
  title: "Low Cut Connie; live, loud",
  startsAt: "2026-12-24T01:00:00.000Z", // Dec 23, 8 PM in Philadelphia
  endsAt: "2026-12-24T04:00:00.000Z",
  venueName: "Johnny Brenda's",
  venueAddress: "1201 N Frankford Ave",
  description: "Doors at 7.\nBring C:\\ash",
};
/** The file's lines, with folded ones joined again. */
const lines = (e: CalendarEvent) => icsFile(e, URL_, NOW).replaceAll("\r\n ", "").split("\r\n");

describe("icsFile", () => {
  it("describes the event, with special characters escaped", () => {
    expect(lines(show)).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Event Discovery//EN",
      "BEGIN:VEVENT",
      "UID:1@event-discovery",
      "DTSTAMP:20261222T120000Z",
      "DTSTART:20261224T010000Z",
      "DTEND:20261224T040000Z",
      "SUMMARY:Low Cut Connie\\; live\\, loud",
      "LOCATION:Johnny Brenda's\\, 1201 N Frankford Ave",
      `DESCRIPTION:Doors at 7.\\nBring C:\\\\ash\\n\\n${URL_}`,
      `URL:${URL_}`,
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("assumes two hours when no end is given", () => {
    expect(lines({ ...show, endsAt: null })).toContain("DTEND:20261224T030000Z");
  });

  it("makes an event with only a date an all-day one, ending the day after its last", () => {
    const day = { ...show, startsAt: "2026-12-23T05:00:00.000Z" };
    for (const endsAt of [null, "2026-12-24T04:59:00.000Z", "2026-12-24T05:00:00.000Z"]) {
      expect(lines({ ...day, endsAt })).toEqual(expect.arrayContaining(["DTSTART;VALUE=DATE:20261223", "DTEND;VALUE=DATE:20261224"]));
    }
    // Three days, across the change to summer time.
    const weekend = { ...show, startsAt: "2027-03-13T05:00:00.000Z", endsAt: "2027-03-16T03:59:00.000Z" };
    expect(lines(weekend)).toEqual(expect.arrayContaining(["DTSTART;VALUE=DATE:20270313", "DTEND;VALUE=DATE:20270316"]));
  });

  it("keeps lines within 75 bytes without splitting a character", () => {
    const title = "Zoë’s 🎷 night ".repeat(20).trim();
    const file = icsFile({ ...show, title }, URL_, NOW);
    for (const line of file.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(file.replaceAll("\r\n ", "")).toContain(`SUMMARY:${title}`);
  });
});

it("fills in Google Calendar", () => {
  const q = new URL(googleCalendarHref(show, URL_)).searchParams;
  expect(q.get("text")).toBe(show.title);
  expect(q.get("dates")).toBe("20261224T010000Z/20261224T040000Z");
  expect(q.get("location")).toBe("Johnny Brenda's, 1201 N Frankford Ave");
  expect(q.get("details")).toContain(URL_);
});
