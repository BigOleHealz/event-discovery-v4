import { isCategoryId, type CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { createHash } from "node:crypto";
import { cleanTitle, cleanUrl, excerpt, normalizeTitle } from "../lib/text";
import { sameStreetAddress } from "../lib/address";
import { hasTime, parseLocalIso } from "../lib/time";
import { isEventNode, extractJsonLd, str, types } from "../parse/jsonld";
import { PHILLY_JSONLD_VENUES, type VenuePage } from "../sources/philly-venues";
import { categoryAtVenue } from "../pipeline/categorize";
import type { SourceAdapter } from "./types";

export type JsonLdVenuesConfig = {
  /** Venue pages to crawl. Defaults to the Philadelphia seed list in src/sources/philly-venues.ts. */
  venues?: VenuePage[];
};

/**
 * Reads schema.org Event JSON-LD from venue pages, as plain HTTP (no browser). A venue either
 * lists its events with JSON-LD on the list page, or (with `detailLinks`) links to one page per
 * event that carries it. Each family of venue sites gets its own source id, so it has its own
 * kill switch; `sources.config.venues` overrides the built-in list per deploy.
 */
export function jsonLdVenuesAdapter(sourceId: string, defaults: VenuePage[]): SourceAdapter {
  return {
    sourceId,
    async *fetchEvents(source, ctx) {
      const cfg = (source.config ?? {}) as JsonLdVenuesConfig;
      const venues = (cfg.venues?.length ? cfg.venues : defaults).filter((v) => v.enabled !== false);
      let failures = 0;
      for (const venue of venues) {
        let count = 0;
        let failed = false;
        const listUrls = [venue.url, ...(venue.extraUrls ?? [])];
        const pages: string[] = [];
        for (const url of listUrls) {
          let html: string;
          try {
            html = await ctx.http.text(url, { signal: ctx.signal, respectRobots: true });
          } catch (err) {
            failed = true;
            ctx.reportUnread(new URL(url).origin);
            ctx.log(`${venue.name}: ${(err as Error).message}`);
            continue;
          }
          if (venue.detailLinks) pages.push(...detailLinks(html, url, venue.detailLinks));
          else {
            const events = eventsFromHtml(html, url, venue).map((e) => ({ ...e, sourceId }));
            count += events.length;
            yield* events;
          }
        }
        const linked = [...new Set(pages)];
        const unique = linked.slice(0, venue.maxDetailPages ?? 80);
        for (const url of linked.slice(unique.length)) ctx.reportUnread(url);
        const seen = new Set<string>();
        for (const url of unique) {
          let html: string;
          try {
            html = await ctx.http.text(url, { signal: ctx.signal, respectRobots: true });
          } catch (err) {
            ctx.log(`${venue.name}: ${url}: ${(err as Error).message}`);
            ctx.reportUnread(url);
            continue;
          }
          const events = eventsFromHtml(html, url, venue);
          // Still linked, so an event page without an event is a page we failed to understand.
          if (!events.length) ctx.reportUnread(url);
          for (const e of events) {
            if (seen.has(e.externalId)) continue;
            seen.add(e.externalId);
            count++;
            yield { ...e, sourceId };
          }
        }
        if (failed && count === 0) failures++;
        if (count === 0) ctx.reportUnread(new URL(venue.url).origin);
        ctx.reportVenue(venue.name, count);
        ctx.log(`${venue.name}: ${count} events${venue.detailLinks ? ` from ${unique.length} event pages` : ""}`);
      }
      if (failures === venues.length && venues.length > 0) throw new Error("every venue page failed to load");
    },
  };
}

export const jsonldVenues = jsonLdVenuesAdapter("jsonld-venues", PHILLY_JSONLD_VENUES);

/** "Johnny Brenda&#8217;s" and "Johnny Brenda's" are the same place. */
const sameName = (a: string, b: string) => normalizeTitle(cleanTitle(a)) === normalizeTitle(cleanTitle(b));

/** Absolute links on a page whose URL matches `pattern` (a regular expression source), in page order. */
export function detailLinks(html: string, pageUrl: string, pattern: string): string[] {
  const re = new RegExp(pattern, "i");
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)/gi)) {
    let url: string;
    try {
      url = new URL(decodeEntities(m[1]!), pageUrl).toString();
    } catch {
      continue;
    }
    if (re.test(url) && !out.includes(url)) out.push(url);
  }
  return out;
}

const decodeEntities = (s: string) => s.replace(/&amp;/g, "&").replace(/&#0?38;/g, "&");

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
  if (venue.skip && [title, place?.name].some((s) => s && new RegExp(venue.skip!, "i").test(s))) return null;
  const offers = offersOf(node.offers, venue.zeroPriceUnknown);
  const status = String(node.eventStatus ?? "").toLowerCase();

  // A place with only a name ("Black Box") is usually a room at the venue. Only a place
  // with its own address or coordinates counts as somewhere else.
  const atVenue = !place || (!place.address && place.lat == null) || (!!place.name && sameName(place.name, venue.name)) ||
    (!!place.address && !!venue.address && sameStreetAddress(place.address, venue.address));
  const externalId = eventExternalId(url, pageUrl, title, startsAt);
  return {
    sourceId: "jsonld-venues",
    externalId,
    sourceUrl: pageUrl,
    url: url ?? pageUrl,
    title: cleanTitle(title),
    // The Events Calendar plugin leaves a written-out "\n" at the end.
    description: excerpt(str(node.description)?.replace(/\\n/g, " ")),
    categoryId:
      venue.categoryId && isCategoryId(venue.categoryId)
        ? venue.categoryId
        : (categoryFromType(node) ?? categoryAtVenue(venue, title)),
    startsAt,
    endsAt,
    venue: {
      name: atVenue || !place?.name || isOnline(place.name) ? venue.name : cleanTitle(place.name),
      // At the venue, keep its configured address so every event resolves to one venue row.
      address: atVenue ? (venue.address ?? place?.address) : place?.address,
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
    performers: performersOf(node.performer ?? node.performers),
    status: status.includes("cancel") ? "cancelled" : status.includes("postpone") ? "postponed" : "scheduled",
  };
}

/** Names of the performers. Some sites write only the type, as the text "Organization"; that is dropped later. */
function performersOf(value: unknown): string[] | undefined {
  const names = (Array.isArray(value) ? value : [value]).flatMap((v) => str(v) ?? []);
  return names.length ? names : undefined;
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

function offersOf(value: unknown, zeroUnknown = false): Pick<NormalizedEvent, "priceMin" | "priceMax" | "currency"> {
  const list = (Array.isArray(value) ? value : value ? [value] : []) as Record<string, unknown>[];
  const prices: number[] = [];
  let currency: string | undefined;
  for (const o of list) {
    for (const key of ["price", "lowPrice", "highPrice"]) {
      // "Free – 55": free for some people, such as members.
      if (/\bfree\b/i.test(String(o[key] ?? ""))) prices.push(0);
      // One price, or a range written as text: "20 – 25".
      for (const m of String(o[key] ?? "").replace(/,(?=\d{3})/g, "").match(/\d+(?:\.\d+)?/g) ?? []) {
        if (!(zeroUnknown && Number(m) === 0)) prices.push(Number(m));
      }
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
