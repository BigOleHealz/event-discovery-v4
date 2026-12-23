import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle, cleanUrl, excerpt, htmlToText } from "../lib/text";
import { DEFAULT_TZ, zonedTimeToUtc } from "../lib/time";
import { uniqueByPerformance } from "./jsonld-venues";
import type { SourceAdapter } from "./types";

const SOURCE_ID = "penn-museum";
const LIST_URL = "https://www.penn.museum/calendar";
const PAGE_SIZE = 15;
/** Three months of events fill two pages. robots.txt asks for 15 seconds between requests. */
const MAX_PAGES = 4;

const VENUE = { name: "Penn Museum", address: "3260 South St", city: "Philadelphia", region: "PA", postalCode: "19104", lat: 39.9501, lng: -75.1914 };

/** The museum's calendar: server-rendered cards, with no feed or structured data (checked 2026-12-23). */
export const pennMuseum: SourceAdapter = {
  sourceId: SOURCE_ID,
  async *fetchEvents(_source, ctx) {
    const events: NormalizedEvent[] = [];
    let cards = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const start = page * PAGE_SIZE;
      const url = page === 0 ? LIST_URL : `${LIST_URL}/list.events/-?start=${start}`;
      const html = await ctx.http.text(url, { signal: ctx.signal, respectRobots: true });
      const found = html.split(/<div class="card\b/).slice(1);
      cards += found.length;
      for (const card of found) events.push(...eventsFromPennCard(card, ctx.now));
      if (!html.includes(`start=${start + PAGE_SIZE}`)) break;
      if (page === MAX_PAGES - 1) ctx.reportUnread();
    }
    ctx.log(`${events.length} events from ${cards} listings`);
    yield* uniqueByPerformance(events);
  },
};

/**
 * One calendar card → one event per date and start time. None when the card has no exact date
 * ("Select Dates in Jan."), or when most people can't turn up. Exported for tests.
 */
export function eventsFromPennCard(card: string, now: Date): NormalizedEvent[] {
  const link = /href="(\/calendar\/(\d+)\/[^"]*)"[^>]*><h2[^>]*>([\s\S]*?)<\/h2>/.exec(card);
  const [dates, times] = [...card.matchAll(/<p class="text-sm[^"]*">([\s\S]*?)<\/p>/g)].map((m) => htmlToText(m[1]!));
  if (!link || !dates || !times) return [];
  const tags = [...card.matchAll(/<span class="tag">([\s\S]*?)<\/span>/g)].map((m) => htmlToText(m[1]!));
  if (tags.some((t) => ["Virtual", "Penn Students", "K12 Teachers"].includes(t))) return [];

  const subtitle = htmlToText(/<p class="h6">([\s\S]*?)<\/p>/.exec(card)?.[1] ?? "");
  const url = cleanUrl(link[1], LIST_URL)!;
  const { starts, end } = parseTimes(times);
  return parseDates(dates, now).flatMap(([y, mo, d]) =>
    starts.map(([h, mi]) => ({
      sourceId: SOURCE_ID,
      externalId: link[2]!,
      sourceUrl: LIST_URL,
      url,
      title: cleanTitle(htmlToText(link[3]!)),
      description: excerpt([subtitle, tags.includes("Included With Admission") && "Included with museum admission"].filter(Boolean).join(". ")),
      categoryId: categoryOf(tags),
      startsAt: zonedTimeToUtc(y, mo, d, h, mi),
      endsAt: end && zonedTimeToUtc(y, mo, d, end[0], end[1]),
      venue: VENUE,
      imageUrl: cleanUrl(/<img src="([^"]+)"/.exec(card)?.[1]),
      ...(tags.includes("Free") ? { priceMin: 0, priceMax: 0, currency: "USD" } : {}),
      status: "scheduled" as const,
    })),
  );
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** "Sunday, Dec. 27" or "Dec. 29 & 30" → [year, month, day]. The site gives no year, so it is the next such date. */
function parseDates(text: string, now: Date): [number, number, number][] {
  const m = /^(?:([a-z]+day),\s*)?([a-z]{3})[a-z]*\.?\s+(\d{1,2}(?:\s*&\s*\d{1,2})*)$/i.exec(text);
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) + 1 : 0;
  if (!m || !month) return [];
  const [year, thisMonth] = new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TZ }).format(now).split("-").map(Number) as [number, number];
  // A month long gone means next year; last month's leftovers stay in the past.
  const y = month < thisMonth - 2 ? year + 1 : year;
  const days = m[3]!.split("&").map(Number);
  const weekday = m[1] && WEEKDAYS.indexOf(m[1].toLowerCase());
  // A weekday that doesn't fit means the year is wrong, and a wrong date is worse than none.
  if (typeof weekday === "number" && new Date(Date.UTC(y, month - 1, days[0])).getUTCDay() !== weekday) return [];
  return days.map((d) => [y, month, d]);
}

/** "11:00 am - 4:00 pm ET" is one event with an end; "10:30 am & 2:00 pm ET" is two starts. */
function parseTimes(text: string): { starts: [number, number][]; end?: [number, number] } {
  const all = [...text.matchAll(/(\d{1,2}):(\d{2})\s*([ap])m/gi)].map(
    (m): [number, number] => [(Number(m[1]) % 12) + (m[3]!.toLowerCase() === "p" ? 12 : 0), Number(m[2])],
  );
  return /\d\s*[ap]m\s*[-–]/i.test(text) && all.length === 2 ? { starts: [all[0]!], end: all[1] } : { starts: all };
}

function categoryOf(tags: string[]): CategoryId {
  if (tags.includes("Kids & Families")) return "family";
  if (tags.includes("Lectures") || tags.includes("Classes & Workshops")) return "education-talks";
  if (tags.includes("Festivities")) return "festivals-fairs";
  return "arts-theatre";
}
