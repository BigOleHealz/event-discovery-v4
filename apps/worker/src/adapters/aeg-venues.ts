import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle, cleanUrl, excerpt, htmlToText } from "../lib/text";
import { parseLocalIso } from "../lib/time";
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
        let feed: AegFeed;
        try {
          feed = await ctx.http.json<AegFeed>(venue.feedUrl, { signal: ctx.signal, respectRobots: true });
        } catch (err) {
          failures++;
          ctx.reportUnread(venue.feedUrl);
          ctx.reportVenue(venue.name, 0);
          ctx.log(`${venue.name}: ${(err as Error).message}`);
          continue;
        }
        let count = 0;
        for (const raw of feed.events ?? []) {
          const e = normalizeAegEvent(sourceId, raw, venue);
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
