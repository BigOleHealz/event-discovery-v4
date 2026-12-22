import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import type { VenuePage } from "../sources/philly-venues";
import { normalizeJsonLdEvent } from "./jsonld-venues";
import type { SourceAdapter } from "./types";

export type CityWineryConfig = {
  /** City Winery's own name for the location, as its site passes it. */
  location: string;
  venue: VenuePage;
};

const DEFAULTS: CityWineryConfig = {
  location: "Philadelphia",
  venue: {
    name: "City Winery Philadelphia",
    url: "https://citywinery.com/pages/events/philadelphia",
    address: "990 Filbert St",
    lat: 39.9525,
    lng: -75.1563,
    defaultCategoryId: "music",
  },
};

const API = "https://awsapi.citywinery.com/api/events";
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

/**
 * City Winery's events page loads its listings from a public JSON endpoint that returns
 * schema.org Event objects, one per show (two sets are two events). Reading it directly
 * gives exact times without rendering the page.
 */
export const cityWinery: SourceAdapter = {
  sourceId: "city-winery",
  async *fetchEvents(source, ctx) {
    const cfg = { ...DEFAULTS, ...(source.config as Partial<CityWineryConfig>) };
    for (let page = 1; page <= MAX_PAGES; page++) {
      const url = `${API}?${new URLSearchParams({ location: cfg.location, pageSize: String(PAGE_SIZE), page: String(page) })}`;
      const body = await ctx.http.json<{ totalPages?: number; events?: Record<string, unknown>[] }>(url, { signal: ctx.signal, respectRobots: true });
      for (const node of body.events ?? []) {
        const e = normalizeCityWineryEvent(node, cfg.venue);
        if (e) yield e;
      }
      if (page >= (body.totalPages ?? 1)) break;
      if (page === MAX_PAGES) ctx.reportUnread();
    }
  },
};

/** One API item → our shape. Exported for tests. */
export function normalizeCityWineryEvent(node: Record<string, unknown>, venue: VenuePage): NormalizedEvent | null {
  const e = normalizeJsonLdEvent(node, venue.url, venue);
  if (!e) return null;
  // Ticket links point at the ticketing vendor's dev hostname; the site links the same path on tickets.citywinery.com.
  const url = e.url ? e.url.replace(/^https:\/\/[^/]+\.vivenushop\.dev\//, "https://tickets.citywinery.com/") : undefined;
  const genres = Array.isArray(node.genre) ? node.genre.map(String) : [];
  return {
    ...e,
    sourceId: "city-winery",
    externalId: url ?? e.externalId,
    url,
    categoryId: categoryFromGenres(genres) ?? e.categoryId,
    // "Main Stage, City Winery Philadelphia" and "The Loft at ..." are rooms at one address.
    venue: { ...e.venue, name: venue.name },
  };
}

function categoryFromGenres(genres: string[]): CategoryId | undefined {
  const g = genres.join(" ").toLowerCase();
  if (/comedy/.test(g)) return "comedy";
  if (/theat(er|re)|musical/.test(g)) return "arts-theatre";
  if (/book tour|poetry|talk/.test(g)) return "education-talks";
  if (/brunch|wine|tasting|dinner/.test(g) && !/r&b|soul|jazz|rock|pop|folk|blues|hip-hop|tribute|country|latin/.test(g)) return "food-drink";
  if (/game night|trivia|bingo|karaoke/.test(g)) return "nightlife";
  if (/r&b|soul|jazz|blues|rock|pop|folk|americana|hip-hop|tribute|country|latin|reggae|gospel|singer/.test(g)) return "music";
  return undefined;
}
