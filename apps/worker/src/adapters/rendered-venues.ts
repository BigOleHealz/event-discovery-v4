import type { NormalizedEvent } from "@event-discovery/db/types";
import type { PageRenderer, RenderOptions } from "../lib/browser";
import { cleanTitle, cleanUrl, excerpt } from "../lib/text";
import { parseLocalIso } from "../lib/time";
import { categoryAtVenue } from "../pipeline/categorize";
import { type ExtractedEvent, extractEventsWithLlm, MAX_CHARS } from "../pipeline/extract";
import type { VenuePage } from "../sources/philly-venues";
import { detailLinks, eventExternalId, eventsFromHtml, uniqueByPerformance } from "./jsonld-venues";
import { eventsFromPhilamoca } from "./philamoca";
import { type AdapterContext, type SourceAdapter, SourceSkipped } from "./types";

export type Place = { name: string; address: string; lat?: number; lng?: number };

export type RenderedVenuePage = VenuePage & RenderOptions & {
  /** Skip JSON-LD and go straight to LLM extraction (for pages whose JSON-LD is known to be incomplete). */
  forceLlm?: boolean;
  /** The page has its own exact parser: read it as plain HTML, with no browser or Claude. */
  format?: "philamoca";
  /**
   * For presenters with several halls: hall names the page uses (matched case-insensitively
   * as a substring of the extracted venue name) → where that is.
   */
  places?: Record<string, Place>;
};

export type RenderedVenuesConfig = { venues?: RenderedVenuePage[] };

/**
 * Venues whose listings only appear after JavaScript runs. Each page is rendered in
 * headless Chromium; schema.org JSON-LD is read when the rendered page has it, and
 * Claude extracts the events from the page text when it doesn't.
 */
export function renderedVenuesAdapter(
  sourceId: string,
  defaults: RenderedVenuePage[],
  getRenderer: () => PageRenderer,
): SourceAdapter {
  return {
    sourceId,
    async *fetchEvents(source, ctx) {
      const cfg = source.config as RenderedVenuesConfig;
      const venues = (cfg.venues?.length ? cfg.venues : defaults).filter((v) => v.enabled !== false);
      if (!venues.length) throw new SourceSkipped("no venue pages configured");
      let failures = 0;
      let needKey = 0;
      for (const venue of venues) {
        try {
          const events = await eventsFromVenue(sourceId, venue, getRenderer, ctx);
          if (events === null) {
            needKey++;
            ctx.reportUnread(new URL(venue.url).origin);
            continue;
          }
          ctx.log(`${venue.name}: ${events.length} events`);
          if (!events.length) ctx.reportUnread(new URL(venue.url).origin);
          ctx.reportVenue(venue.name, events.length);
          yield* events;
        } catch (err) {
          failures++;
          ctx.reportUnread(new URL(venue.url).origin);
          ctx.reportVenue(venue.name, 0);
          ctx.log(`${venue.name}: ${(err as Error).message.split("\n")[0]}`);
        }
      }
      if (failures === venues.length) throw new Error("every venue page failed");
      if (needKey > 0 && needKey + failures === venues.length) {
        // A page that broke is a failure to report, even when the rest only lack a key.
        if (failures) throw new Error(`${failures} of ${venues.length} venue pages failed to load, and the rest need ANTHROPIC_API_KEY`);
        throw new SourceSkipped("pages have no JSON-LD and ANTHROPIC_API_KEY is not set");
      }
    },
  };
}

/** Events from one venue's pages, or null when they need Claude and there is no key. */
async function eventsFromVenue(sourceId: string, venue: RenderedVenuePage, getRenderer: () => PageRenderer, ctx: AdapterContext): Promise<NormalizedEvent[] | null> {
  if (venue.format === "philamoca") {
    const html = await ctx.http.text(venue.url, { signal: ctx.signal, respectRobots: true });
    return eventsFromPhilamoca(sourceId, html, venue);
  }
  const renderer = getRenderer();
  const out: NormalizedEvent[] = [];
  let urls = [venue.url, ...(venue.extraUrls ?? [])];
  if (venue.detailLinks) {
    // The list page only names the shows; each show's own page has its dates.
    const pages: string[] = [];
    for (const url of urls) {
      const list = await renderer.render(url, venue, ctx.signal);
      pages.push(...detailLinks(list.html, list.url, venue.detailLinks));
    }
    const linked = [...new Set(pages)];
    urls = linked.slice(0, venue.maxDetailPages ?? 20);
    for (const url of linked.slice(urls.length)) ctx.reportUnread(url);
    ctx.log(`${venue.name}: ${urls.length} show pages`);
  }
  for (const url of urls) {
    const page = await renderer.render(url, venue, ctx.signal);
    if (!venue.forceLlm) {
      const fromJsonLd = eventsFromHtml(page.html, page.url, venue).map((e) => ({ ...e, sourceId }));
      if (fromJsonLd.length) {
        ctx.log(`${venue.name}: ${fromJsonLd.length} events from JSON-LD after rendering`);
        out.push(...fromJsonLd);
        continue;
      }
    }
    const extracted = await extractEventsWithLlm({ pageUrl: page.url, venueName: venue.name, text: page.text, today: ctx.now });
    if (extracted === null) {
      ctx.log(`${venue.name}: no JSON-LD on ${page.url} and ANTHROPIC_API_KEY is not set; skipped`);
      return null;
    }
    ctx.log(`${venue.name}: ${extracted.length} events extracted by Claude from ${page.text.length} characters`);
    const events = extracted.map((e) => fromExtracted(sourceId, e, page.url, venue)).filter((e): e is NormalizedEvent => e !== null);
    if (!events.length || page.text.length > MAX_CHARS) ctx.reportUnread(page.url);
    out.push(...uniqueByPerformance(events));
  }
  return out;
}

/** An LLM-extracted event → our shape. Exported for tests. */
export function fromExtracted(sourceId: string, e: ExtractedEvent, pageUrl: string, venue: RenderedVenuePage): NormalizedEvent | null {
  const startsAt = parseLocalIso(e.start);
  if (!startsAt || !e.title.trim()) return null;
  const endsAt = e.end ? parseLocalIso(e.end) ?? undefined : undefined;
  const url = cleanUrl(e.url, pageUrl);
  const title = cleanTitle(e.title);
  const hall = e.venueName
    ? Object.entries(venue.places ?? {}).find(([key]) => e.venueName!.toLowerCase().includes(key.toLowerCase()))?.[1]
    : undefined;
  const elsewhere = !hall && e.venueName && e.venueName.toLowerCase() !== venue.name.toLowerCase() && e.address;
  const prices = [e.priceMin, e.priceMax].filter((p): p is number => typeof p === "number" && p >= 0);
  return {
    sourceId,
    // The event's own link is stable across runs; otherwise key on title and start.
    externalId: eventExternalId(url, pageUrl, title, startsAt),
    sourceUrl: pageUrl,
    url: url ?? pageUrl,
    title,
    description: excerpt(e.description),
    categoryId: categoryAtVenue(venue, title, e.description ?? undefined),
    startsAt,
    endsAt: endsAt && endsAt > startsAt ? endsAt : undefined,
    venue: hall
      ? { name: hall.name, address: hall.address, city: "Philadelphia", region: "PA", ...(hall.lat != null ? { lat: hall.lat, lng: hall.lng } : {}) }
      : elsewhere
        ? { name: e.venueName!, address: e.address! }
        : { name: venue.name, address: venue.address, city: "Philadelphia", region: "PA", ...(venue.lat != null ? { lat: venue.lat, lng: venue.lng } : {}) },
    ...(prices.length ? { priceMin: Math.min(...prices), priceMax: Math.max(...prices), currency: "USD" } : {}),
    status: e.soldOutOrCancelled === "cancelled" ? "cancelled" : e.soldOutOrCancelled === "postponed" ? "postponed" : "scheduled",
  };
}
