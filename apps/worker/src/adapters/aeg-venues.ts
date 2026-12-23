import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle, cleanUrl, excerpt, htmlToText } from "../lib/text";
import { parseLocalIso, parseUsDateTime } from "../lib/time";
import { categoryAtVenue } from "../pipeline/categorize";
import type { AegVenue } from "../sources/philly-aeg";
import type { SourceAdapter } from "./types";

export type AegVenuesConfig = { venues?: AegVenue[] };

/**
 * Venues run by AEG Presents (ticketed on AXS) build their calendars in the browser from a
 * public JSON file, the same one their own pages load. Reading that file gives exact
 * times, ticket links and images without rendering the page or asking Claude.
 */
export function aegVenuesAdapter(sourceId: string, defaults: AegVenue[]): SourceAdapter {
  return {
    sourceId,
    async *fetchEvents(source, ctx) {
      const cfg = (source.config ?? {}) as AegVenuesConfig;
      const venues = (cfg.venues?.length ? cfg.venues : defaults).filter((v) => v.enabled !== false);
      let failures = 0;
      for (const venue of venues) {
        let events: (NormalizedEvent | null)[];
        try {
          const opts = { signal: ctx.signal, respectRobots: true };
          events =
            venue.format === "html"
              ? eventsFromAegHtml(sourceId, await ctx.http.text(venue.feedUrl, opts), venue)
              : ((await ctx.http.json<AegFeed>(venue.feedUrl, opts)).events ?? []).map((raw) => normalizeAegEvent(sourceId, raw, venue));
        } catch (err) {
          failures++;
          ctx.reportUnread(venue.feedUrl);
          ctx.reportVenue(venue.name, 0);
          ctx.log(`${venue.name}: ${(err as Error).message}`);
          continue;
        }
        let count = 0;
        for (const e of events) {
          if (!e || e.startsAt > ctx.until) continue;
          count++;
          yield e;
        }
        ctx.log(`${venue.name}: ${count} events`);
        if (count === 0) ctx.reportUnread(venue.feedUrl);
        ctx.reportVenue(venue.name, count);
      }
      if (failures === venues.length && venues.length > 0) throw new Error("every venue feed failed to load");
    },
  };
}

/** One AEG feed event → our shape. Exported for tests. */
export function normalizeAegEvent(sourceId: string, e: AegEvent, venue: AegVenue): NormalizedEvent | null {
  if (e.active === false || e.private || !e.eventId) return null;
  const title = cleanTitle(e.title?.eventTitleText ?? e.title?.headlinersText ?? "");
  const startsAt = e.eventDateTimeISO ? parseLocalIso(e.eventDateTimeISO) : e.eventDateTime ? parseLocalIso(e.eventDateTime) : null;
  if (!title || !startsAt) return null;
  const supporting = e.title?.supportingText ? cleanTitle(e.title.supportingText) : "";
  const presentedBy = e.title?.presentedByText ? cleanTitle(e.title.presentedByText) : "";
  const bio = e.bio ? htmlToText(e.bio) : "";
  const description = excerpt([presentedBy && `${presentedBy} ${title}.`, supporting && `With ${supporting}.`, e.age, bio].filter(Boolean).join(" "));
  const status = (e.ticketing?.status ?? "").toLowerCase();
  const low = price(e.ticketPriceLow ?? e.ticketPrice);
  const high = price(e.ticketPriceHigh ?? e.ticketPrice);
  const fv = e.venue;
  return {
    sourceId,
    externalId: String(e.eventId),
    sourceUrl: venue.feedUrl,
    url: `${venue.siteUrl.replace(/\/$/, "")}/events/detail/?event_id=${e.eventId}`,
    title,
    description,
    performers: supporting ? [`with ${supporting}`] : undefined,
    categoryId: categoryAtVenue(venue, title, bio),
    startsAt,
    venue: {
      name: venue.name,
      address: venue.address,
      city: fv?.city || "Philadelphia",
      region: fv?.state || "PA",
      postalCode: fv?.postalCode || undefined,
      lat: venue.lat,
      lng: venue.lng,
    },
    imageUrl: largestImage(e.media),
    ...(low ? { priceMin: low, priceMax: Math.max(low, high ?? low), currency: e.currency || "USD" } : {}),
    status: status.includes("cancel") ? "cancelled" : status.includes("postpone") ? "postponed" : "scheduled",
  };
}

/** The list page of an AEG site without a JSON file. Exported for tests. */
export function eventsFromAegHtml(sourceId: string, html: string, venue: AegVenue): NormalizedEvent[] {
  const out: NormalizedEvent[] = [];
  for (const entry of html.split(/<div class="entry\b/).slice(1)) {
    const text = (re: RegExp) => htmlToText(re.exec(entry)?.[1] ?? "");
    const id = /\/events\/detail\/(\d+)/.exec(entry)?.[1];
    const title = cleanTitle(text(/<h3[^>]*>([\s\S]*?)<\/h3>/));
    // "Thu, Jan 14, 2027" and "Show 8:00 PM"
    const date = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(text(/<span class="date">([\s\S]*?)<\/span>\s*<span class="time">/));
    const time = /Show\s*(\d{1,2}:\d{2} [AP]M)/i.exec(text(/<span class="time">([\s\S]*?)<\/div>/))?.[1];
    const month = date ? MONTHS.indexOf(date[1]!) + 1 : 0;
    const startsAt = month && time ? parseUsDateTime(`${month}/${date![2]}/${date![3]}`, time) : null;
    if (!id || !title || !startsAt) continue;
    const [presentedBy, tour] = [...entry.matchAll(/<h5[^>]*>([\s\S]*?)<\/h5>/g)].map((m) => htmlToText(m[1]!));
    const supporting = text(/<h4[^>]*>([\s\S]*?)<\/h4>/);
    const button = text(/(<a [^>]*btn-tickets[\s\S]*?<\/a>)/).toLowerCase();
    out.push({
      sourceId,
      externalId: id,
      sourceUrl: venue.feedUrl,
      url: `${venue.siteUrl}/events/detail/${id}`,
      title,
      description: excerpt([presentedBy, tour, supporting].filter(Boolean).join(". ")),
      performers: supporting ? [`with ${supporting}`] : undefined,
      categoryId: categoryAtVenue(venue, title, tour),
      startsAt,
      venue: { name: venue.name, address: venue.address, city: venue.city ?? "Philadelphia", region: "PA", lat: venue.lat, lng: venue.lng },
      imageUrl: cleanUrl(/<img src="([^"]+)"/.exec(entry)?.[1]),
      status: button.includes("cancel") ? "cancelled" : button.includes("postpone") ? "postponed" : "scheduled",
    });
  }
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "$25.00" → 25. AEG writes "$0" when the price isn't published, so zero means unknown. */
function price(value: string | null | undefined): number | undefined {
  const n = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function largestImage(media: AegEvent["media"]): string | undefined {
  const best = Object.values(media ?? {}).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  return cleanUrl(best?.file_name);
}

type AegFeed = { events?: AegEvent[] };

export type AegEvent = {
  eventId: string | number;
  active?: boolean;
  private?: boolean;
  title?: {
    eventTitleText?: string | null;
    headlinersText?: string | null;
    supportingText?: string | null;
    presentedByText?: string | null;
  };
  age?: string | null;
  currency?: string | null;
  eventDateTime?: string | null;
  eventDateTimeISO?: string | null;
  ticketing?: { status?: string | null; url?: string | null };
  ticketPrice?: string | null;
  ticketPriceLow?: string | null;
  ticketPriceHigh?: string | null;
  bio?: string | null;
  venue?: { title?: string; address?: string; city?: string; state?: string; postalCode?: string } | null;
  media?: Record<string, { width?: number; file_name?: string }> | null;
};
