import { isCategoryId, type CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { createHash } from "node:crypto";
import { cleanTitle, cleanUrl, excerpt } from "../lib/text";
import { hasTime, parseLocalIso } from "../lib/time";
import { isEventNode, extractJsonLd, str, types } from "../parse/jsonld";
import { PHILLY_JSONLD_VENUES, type VenuePage } from "../sources/philly-venues";
import { categorizeByRules } from "../pipeline/categorize";
import type { SourceAdapter } from "./types";

export type JsonLdVenuesConfig = {
  /** Venue pages to crawl. Defaults to the Philadelphia seed list in src/sources/philly-venues.ts. */
  venues?: VenuePage[];
};

export const jsonldVenues: SourceAdapter = {
  sourceId: "jsonld-venues",
  async *fetchEvents(source, ctx) {
    const cfg = source.config as JsonLdVenuesConfig;
    const venues = (cfg.venues?.length ? cfg.venues : PHILLY_JSONLD_VENUES).filter((v) => v.enabled !== false);
    let failures = 0;
    for (const venue of venues) {
      let count = 0;
      for (const url of [venue.url, ...(venue.extraUrls ?? [])]) {
        let html: string;
        try {
          html = await ctx.http.text(url, { signal: ctx.signal, respectRobots: true });
        } catch (err) {
          failures++;
          ctx.log(`${venue.name}: ${(err as Error).message}`);
          continue;
        }
        for (const e of eventsFromHtml(html, url, venue)) {
          count++;
          yield e;
        }
      }
      ctx.log(`${venue.name}: ${count} events`);
    }
    if (failures === venues.length && venues.length > 0) throw new Error("every venue page failed to load");
  },
};

/** schema.org Event nodes on a page → our shape. Exported for tests. */
export function eventsFromHtml(html: string, pageUrl: string, venue: VenuePage): NormalizedEvent[] {
  const out: NormalizedEvent[] = [];
  for (const node of extractJsonLd(html)) {
    if (!isEventNode(node)) continue;
    const e = normalizeJsonLdEvent(node, pageUrl, venue);
    if (e) out.push(e);
  }
  return uniqueByPerformance(out);
}

export function normalizeJsonLdEvent(node: Record<string, unknown>, pageUrl: string, venue: VenuePage): NormalizedEvent | null {
  const title = str(node.name);
  const startRaw = node.startDate as string;
  const startsAt = parseLocalIso(startRaw);
  if (!title || !startsAt) return null;
  const endRaw = typeof node.endDate === "string" ? node.endDate : undefined;
  let endsAt = endRaw ? parseLocalIso(endRaw) ?? undefined : undefined;
  // A date-only end ("2027-01-05") means the whole day.
  if (endsAt && endRaw && !hasTime(endRaw)) endsAt = new Date(endsAt.getTime() + 86_400_000 - 60_000);
  if (endsAt && endsAt <= startsAt) endsAt = undefined;
  // Ticket packs, memberships and season promos are listed as month-long "events".
  if (endsAt && endsAt.getTime() - startsAt.getTime() > 14 * 86_400_000 && !types(node).some((t) => t === "exhibitionevent" || t === "festival")) {
    return null;
  }

  const url = cleanUrl(str(node.url, "url") ?? str(node.url), pageUrl) ?? cleanUrl(str(node["@id"], "@id"), pageUrl);
  const place = placeOf(node.location);
  const offers = offersOf(node.offers);
  const status = String(node.eventStatus ?? "").toLowerCase();

  // A place with only a name ("Black Box") is usually a room at the venue. Only a place
  // with its own address or coordinates counts as somewhere else.
  const atVenue = !place || (!place.address && place.lat == null) || place.name?.toLowerCase() === venue.name.toLowerCase();
  const externalId = eventExternalId(url, pageUrl, title, startsAt);
  return {
    sourceId: "jsonld-venues",
    externalId,
    sourceUrl: pageUrl,
    url: url ?? pageUrl,
    title: cleanTitle(title),
    description: excerpt(str(node.description)),
    categoryId:
      venue.categoryId && isCategoryId(venue.categoryId)
        ? venue.categoryId
        : (categoryFromType(node) ?? categorizeByRules(title) ?? venue.defaultCategoryId),
    startsAt,
    endsAt,
    venue: {
      name: atVenue || !place?.name || isOnline(place.name) ? venue.name : place.name,
      address: place?.address ?? (atVenue ? venue.address : undefined),
      // A free-text address elsewhere carries its own city; don't append Philadelphia to it.
      city: place?.city ?? (atVenue ? "Philadelphia" : undefined),
      region: place?.region ?? (atVenue ? "PA" : undefined),
      postalCode: place?.postalCode,
      ...(place?.lat != null && place.lng != null
        ? { lat: place.lat, lng: place.lng }
        : atVenue && venue.lat != null
          ? { lat: venue.lat, lng: venue.lng }
          : {}),
    },
    imageUrl: cleanUrl(str(node.image, "url") ?? str(node.image), pageUrl),
    ...offers,
    status: status.includes("cancel") ? "cancelled" : status.includes("postpone") ? "postponed" : "scheduled",
  };
}

type Place = { name?: string; address?: string; city?: string; region?: string; postalCode?: string; lat?: number; lng?: number };

function placeOf(value: unknown): Place | null {
  const loc = Array.isArray(value) ? value.find((v) => types(v as Record<string, unknown>).includes("place")) ?? value[0] : value;
  if (!loc) return null;
  if (typeof loc === "string") return { name: loc };
  const obj = loc as Record<string, unknown>;
  const addr = obj.address;
  const geo = obj.geo as Record<string, unknown> | undefined;
  const lat = Number(geo?.latitude);
  const lng = Number(geo?.longitude);
  const a = typeof addr === "object" && addr ? (addr as Record<string, unknown>) : null;
  return {
    name: str(obj.name),
    address: a ? str(a.streetAddress) : typeof addr === "string" ? addr : undefined,
    city: a ? str(a.addressLocality) : undefined,
    region: a ? str(a.addressRegion) : undefined,
    postalCode: a ? str(a.postalCode) : undefined,
    ...(Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng } : {}),
  };
}

function offersOf(value: unknown): Pick<NormalizedEvent, "priceMin" | "priceMax" | "currency"> {
  const list = (Array.isArray(value) ? value : value ? [value] : []) as Record<string, unknown>[];
  const prices: number[] = [];
  let currency: string | undefined;
  for (const o of list) {
    for (const key of ["price", "lowPrice", "highPrice"]) {
      const n = Number(String(o[key] ?? "").replace(/[^0-9.]/g, ""));
      if (o[key] != null && String(o[key]).trim() !== "" && Number.isFinite(n)) prices.push(n);
    }
    const c = str(o.priceCurrency);
    if (!currency && c && /^[A-Za-z]{3}$/.test(c)) currency = c.toUpperCase();
  }
  if (!prices.length) return {};
  return { priceMin: Math.min(...prices), priceMax: Math.max(...prices), currency: currency ?? "USD" };
}

function categoryFromType(node: Record<string, unknown>): CategoryId | undefined {
  const t = types(node);
  if (t.includes("musicevent")) return "music";
  if (t.includes("comedyevent")) return "comedy";
  if (t.includes("theaterevent") || t.includes("danceevent") || t.includes("visualartsevent") || t.includes("exhibitionevent")) return "arts-theatre";
  if (t.includes("screeningevent")) return "film";
  if (t.includes("sportsevent")) return "sports";
  if (t.includes("foodevent")) return "food-drink";
  if (t.includes("childrensevent")) return "family";
  if (t.includes("festival")) return "festivals-fairs";
  if (t.includes("educationevent") || t.includes("literaryevent")) return "education-talks";
  if (t.includes("businessevent") || t.includes("hackathon")) return "tech-business";
  return undefined;
}

function isOnline(name: string) {
  return /^(online|virtual|zoom|tba|tbd)$/i.test(name.trim());
}

/** Stable id for an event found on a venue page: its own URL when it has one. */
export function eventExternalId(url: string | undefined, pageUrl: string, title: string, startsAt: Date) {
  if (url && url !== pageUrl) return url;
  return `${pageUrl}#${hash(`${title}|${startsAt.toISOString()}`)}`;
}

/**
 * Venues often link every performance of a show to one show page. Where a page's events share a
 * URL but start at different times, add the start time to their ids so the performances stay
 * separate events; exact repeats are dropped.
 */
export function uniqueByPerformance(events: NormalizedEvent[]): NormalizedEvent[] {
  const starts = new Map<string, Set<number>>();
  for (const e of events) {
    const set = starts.get(e.externalId) ?? new Set<number>();
    set.add(e.startsAt.getTime());
    starts.set(e.externalId, set);
  }
  const seen = new Set<string>();
  const out: NormalizedEvent[] = [];
  for (const e of events) {
    const id = starts.get(e.externalId)!.size > 1 ? `${e.externalId}#${e.startsAt.toISOString()}` : e.externalId;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id === e.externalId ? e : { ...e, externalId: id });
  }
  return out;
}

function hash(s: string) {
  return createHash("sha1").update(s).digest("hex").slice(0, 16);
}
