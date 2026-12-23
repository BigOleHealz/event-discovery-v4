import { type CategoryId, isCategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { parseLocationText } from "../lib/address";
import { cleanTitle, cleanUrl, excerpt } from "../lib/text";
import { parseIcal } from "../parse/ical";
import type { AdapterContext, SourceAdapter } from "./types";

const LIST_URL = "https://api.phila.gov/phila/calendars/v1";
const ICAL_URL = (id: string) => `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;

export type CityCalendar = {
  id: string;
  name: string;
  /** Used when an event has no LOCATION, e.g. every LOVE Park event is at LOVE Park. */
  defaultVenue?: { name: string; address?: string; lat?: number; lng?: number };
  categoryId?: CategoryId;
};

export type PhilaCalendarsConfig = {
  /**
   * Calendars to read. Defaults to CITY_CALENDARS. Set `discover: true` to list every
   * city calendar from the API instead and keep those matching `include`.
   */
  calendars?: CityCalendar[];
  discover?: boolean;
  /** Case-insensitive patterns on the calendar name. Most of the city's 147 calendars are civic meetings. */
  include: string[];
  exclude: string[];
};

const DEFAULTS: PhilaCalendarsConfig = {
  include: ["special events", "parks (&|and) rec", "love park", "\\boval\\b", "ring it on", "dilworth", "festival", "juneteenth", "history month"],
  exclude: ["meeting", "board", "commission", "hearing", "council", "committee", "zoning", "closure", "wedding"],
};

const LOVE_PARK = { name: "LOVE Park", address: "1599 John F Kennedy Blvd", lat: 39.9541, lng: -75.1653 };
const OVAL = { name: "The Oval", address: "2451 Benjamin Franklin Pkwy" };

/**
 * The city's public, consumer-facing calendars. Picked from the 108 ids the list API
 * returned on 2026-12-19 (the rest are boards, hearings and schools). The list API
 * refuses some cloud IPs, so these are read straight from Google Calendar.
 */
export const CITY_CALENDARS: CityCalendar[] = [
  { id: "tgsk3fjktsup9tp4je8lfbanus@group.calendar.google.com", name: "Office of Special Events" },
  { id: "3efanutsrofqu273785lh789ko@group.calendar.google.com", name: "Philadelphia Parks & Recreation" },
  { id: "rvua773ubdecb44n1ienf6kjeo@group.calendar.google.com", name: "Love Park events", defaultVenue: LOVE_PARK },
  { id: "c_87a5fb2888cbb0d71559573e11b0a6c270183c11e0027079a52434518e229bcb@group.calendar.google.com", name: "The Oval pop-up festival", defaultVenue: OVAL },
  { id: "ff452dfea965269023b9179a8c36c3f8ab95268c20056ed0db66a277a1919565@group.calendar.google.com", name: "Ring It On" },
  { id: "34uoeqtiev2b06o9rt9bqb3lpk@group.calendar.google.com", name: "Juneteenth" },
  { id: "6kfp8odc1an5o5sl874rr3hhck@group.calendar.google.com", name: "Black History Month" },
];

/** Venue hints for calendars found through discovery. Matched by name pattern. */
const KNOWN: { match: RegExp; defaultVenue?: CityCalendar["defaultVenue"]; categoryId?: CategoryId }[] = [
  { match: /love park/i, defaultVenue: LOVE_PARK },
  { match: /\boval\b/i, defaultVenue: OVAL },
  { match: /dilworth/i, defaultVenue: { name: "Dilworth Park", address: "1 S 15th St" } },
];

export const philaCalendars: SourceAdapter = {
  sourceId: "phila-gov-calendars",
  async *fetchEvents(source, ctx) {
    const cfg = { ...DEFAULTS, ...(source.config as Partial<PhilaCalendarsConfig>) };
    const calendars = cfg.calendars?.length ? cfg.calendars : cfg.discover ? await listCalendars(ctx, cfg) : CITY_CALENDARS;
    ctx.log(`reading ${calendars.length} calendars: ${calendars.map((c) => c.name).join("; ")}`);

    for (const cal of calendars) {
      let text: string;
      try {
        text = await ctx.http.text(ICAL_URL(cal.id), { signal: ctx.signal });
      } catch (err) {
        ctx.log(`calendar "${cal.name}" failed: ${(err as Error).message}`);
        // Seasonal calendars are often empty, so only a failed one is worth reporting.
        ctx.reportVenue(cal.name, 0);
        ctx.reportUnread();
        continue;
      }
      yield* icalToEvents(text, cal, ctx.now, ctx.until);
    }
  },
};

async function listCalendars(ctx: AdapterContext, cfg: PhilaCalendarsConfig): Promise<CityCalendar[]> {
  let body: unknown;
  try {
    body = await ctx.http.json<unknown>(LIST_URL, { signal: ctx.signal });
  } catch (err) {
    // The list API sits behind CloudFront, which refuses some cloud IP ranges.
    throw new Error(`${(err as Error).message}. Leave sources.config.discover off to use the built-in calendar list.`);
  }
  const include = cfg.include.map((p) => new RegExp(p, "i"));
  const exclude = cfg.exclude.map((p) => new RegExp(p, "i"));
  return extractCalendars(body)
    .filter((c) => include.some((re) => re.test(c.name)) && !exclude.some((re) => re.test(c.name)))
    .map((c) => {
      const known = KNOWN.find((k) => k.match.test(c.name));
      return { ...c, defaultVenue: known?.defaultVenue, categoryId: known?.categoryId };
    });
}

const CAL_ID = /^[^\s@]+@(group\.calendar\.google\.com|[a-z0-9.-]+\.[a-z]{2,})$/i;
const NAME_KEYS = ["name", "title", "summary", "calendar_name", "calendarName", "label"];

/**
 * Pull { id, name } pairs out of the city's calendar list. The API is undocumented,
 * so this walks the JSON and takes any object holding a Google Calendar id
 * (email-shaped) next to a name-like field.
 */
export function extractCalendars(body: unknown): { id: string; name: string }[] {
  const found = new Map<string, string>();
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const id = Object.entries(obj).find(([k, v]) => typeof v === "string" && CAL_ID.test(v) && /id|calendar|email|address/i.test(k))?.[1] as string | undefined;
    const name = NAME_KEYS.map((k) => obj[k]).find((v): v is string => typeof v === "string" && v.trim() !== "");
    if (id && name && !found.has(id)) found.set(id, name.trim());
    Object.values(obj).forEach(visit);
  };
  visit(body);
  return [...found].map(([id, name]) => ({ id, name }));
}

export function* icalToEvents(text: string, cal: CityCalendar, from: Date, until: Date): Generator<NormalizedEvent> {
  for (const o of parseIcal(text, from, until)) {
    if (!o.summary) continue;
    // The LOVE Park calendar lists City Hall wedding slots, which aren't public events.
    if (/\bweddings?\b/i.test(o.summary)) continue;
    const loc = o.location ? parseLocationText(o.location) : null;
    const venue = loc ?? cal.defaultVenue;
    if (!venue) continue;
    const url = cleanUrl(o.url) ?? firstUrl(o.description);
    yield {
      sourceId: "phila-gov-calendars",
      externalId: o.occurrenceId,
      sourceUrl: url,
      url,
      title: cleanTitle(o.summary),
      description: excerpt(o.description),
      categoryId: cal.categoryId && isCategoryId(cal.categoryId) ? cal.categoryId : undefined,
      startsAt: o.start,
      endsAt: o.end && o.end > o.start ? o.end : undefined,
      venue: {
        name: venue.name,
        address: venue.address,
        city: (loc?.city ?? "Philadelphia") || undefined,
        region: loc?.region ?? "PA",
        postalCode: loc?.postalCode,
        ...(!loc && cal.defaultVenue?.lat != null ? { lat: cal.defaultVenue.lat, lng: cal.defaultVenue.lng } : {}),
      },
      status: o.cancelled ? "cancelled" : "scheduled",
    };
  }
}

function firstUrl(text: string | undefined): string | undefined {
  const m = text ? /https?:\/\/[^\s"'<>)]+/.exec(text) : null;
  return cleanUrl(m?.[0]);
}
