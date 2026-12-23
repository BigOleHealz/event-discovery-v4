import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle, cleanUrl, excerpt } from "../lib/text";
import { parseLocalIso } from "../lib/time";
import { type SourceAdapter, SourceSkipped } from "./types";

const API = "https://app.ticketmaster.com/discovery/v2/events.json";
/** Deep paging stops at size * page < 1000, so the date range is split into windows. */
const PAGE_SIZE = 200;
const MAX_ITEMS_PER_QUERY = 1000;

export type TicketmasterConfig = {
  /** Centre of the search, "lat,lng". Defaults to Philadelphia City Hall. */
  latlong: string;
  radiusMiles: number;
  /** Days per query window; keep small enough that a window holds < 1000 events. */
  windowDays: number;
};

const DEFAULTS: TicketmasterConfig = { latlong: "39.9526,-75.1652", radiusMiles: 20, windowDays: 7 };

export const ticketmaster: SourceAdapter = {
  sourceId: "ticketmaster",
  async *fetchEvents(source, ctx) {
    const apiKey = process.env.TICKETMASTER_API_KEY;
    if (!apiKey) throw new SourceSkipped("TICKETMASTER_API_KEY is not set");
    const cfg = { ...DEFAULTS, ...(source.config as Partial<TicketmasterConfig>) };

    for (let start = ctx.now; start < ctx.until; ) {
      const end = new Date(Math.min(start.getTime() + cfg.windowDays * 86_400_000, ctx.until.getTime()));
      for (let page = 0; page * PAGE_SIZE < MAX_ITEMS_PER_QUERY; page++) {
        const url = new URL(API);
        url.search = new URLSearchParams({
          apikey: apiKey,
          latlong: cfg.latlong,
          radius: String(cfg.radiusMiles),
          unit: "miles",
          locale: "*",
          size: String(PAGE_SIZE),
          page: String(page),
          sort: "date,asc",
          startDateTime: tmDate(start),
          endDateTime: tmDate(end),
        }).toString();
        const body = await ctx.http.json<TmResponse>(url.toString(), { signal: ctx.signal });
        for (const e of body._embedded?.events ?? []) {
          const n = normalizeTicketmasterEvent(e);
          if (n) yield n;
        }
        const totalPages = body.page?.totalPages ?? 0;
        if (page + 1 >= totalPages) break;
        if ((page + 1) * PAGE_SIZE >= MAX_ITEMS_PER_QUERY) {
          ctx.log(`window ${tmDate(start)} has more than ${MAX_ITEMS_PER_QUERY} events; lower windowDays`);
          ctx.reportUnread();
        }
      }
      start = end;
    }
  },
};

/** Ticketmaster wants ISO without milliseconds: 2026-12-19T15:00:00Z. */
function tmDate(d: Date) {
  return `${d.toISOString().slice(0, 19)}Z`;
}

// --- Response shapes (only the fields we read) -----------------------------

type TmName = { name?: string } | undefined;
export type TmEvent = {
  id: string;
  name: string;
  url?: string;
  info?: string;
  description?: string;
  pleaseNote?: string;
  test?: boolean;
  dates?: {
    start?: { dateTime?: string; localDate?: string; localTime?: string; dateTBD?: boolean; dateTBA?: boolean; timeTBA?: boolean; noSpecificTime?: boolean };
    end?: { dateTime?: string };
    status?: { code?: string };
  };
  classifications?: { primary?: boolean; segment?: TmName; genre?: TmName; subGenre?: TmName; type?: TmName; subType?: TmName }[];
  priceRanges?: { min?: number; max?: number; currency?: string }[];
  images?: { url: string; width?: number; ratio?: string; fallback?: boolean }[];
  _embedded?: {
    /** Who performs, headliner first. For sports, the teams. */
    attractions?: { name?: string }[];
    venues?: {
      name?: string;
      address?: { line1?: string };
      city?: TmName;
      state?: { stateCode?: string };
      postalCode?: string;
      location?: { latitude?: string; longitude?: string };
    }[];
  };
};
type TmResponse = { _embedded?: { events?: TmEvent[] }; page?: { totalPages?: number } };

/** Map one Discovery API event to our shape, or null for add-ons like parking passes. */
export function normalizeTicketmasterEvent(e: TmEvent): NormalizedEvent | null {
  if (e.test) return null;
  const start = e.dates?.start;
  if (!start || start.dateTBD || start.dateTBA) return null;
  const cls = e.classifications?.find((c) => c.primary) ?? e.classifications?.[0];
  if (isAddOn(e.name, cls)) return null;

  // dateTime is UTC; without it (time TBA) use the local date and time in Philadelphia.
  const startsAt = start.dateTime
    ? new Date(start.dateTime)
    : start.localDate
      ? parseLocalIso(`${start.localDate}T${start.localTime ?? "00:00:00"}`)
      : null;
  if (!startsAt || Number.isNaN(startsAt.getTime())) return null;

  const v = e._embedded?.venues?.[0];
  const lat = Number(v?.location?.latitude);
  const lng = Number(v?.location?.longitude);
  if (!v?.name) return null;

  const prices = (e.priceRanges ?? []).filter((p) => p.min != null || p.max != null);
  const priceMin = prices.length ? Math.min(...prices.map((p) => p.min ?? p.max!)) : undefined;
  const priceMax = prices.length ? Math.max(...prices.map((p) => p.max ?? p.min!)) : undefined;

  const status = e.dates?.status?.code;
  return {
    sourceId: "ticketmaster",
    externalId: e.id,
    sourceUrl: cleanUrl(e.url),
    url: cleanUrl(e.url),
    title: cleanTitle(e.name),
    description: excerpt(e.description ?? e.info),
    performers: e._embedded?.attractions?.flatMap((a) => a.name ?? []),
    categoryId: ticketmasterCategory(cls),
    startsAt,
    endsAt: e.dates?.end?.dateTime ? new Date(e.dates.end.dateTime) : undefined,
    venue: {
      name: cleanTitle(v.name),
      address: v.address?.line1,
      city: v.city?.name,
      region: v.state?.stateCode,
      postalCode: v.postalCode,
      ...(Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng } : {}),
    },
    imageUrl: cleanUrl(pickImage(e.images)),
    priceMin,
    priceMax,
    currency: prices[0]?.currency?.toUpperCase(),
    status: status === "cancelled" ? "cancelled" : status === "postponed" ? "postponed" : "scheduled",
  };
}

function isAddOn(name: string, cls: NonNullable<TmEvent["classifications"]>[number] | undefined) {
  const labels = [cls?.type?.name, cls?.subType?.name, cls?.segment?.name, cls?.genre?.name].map((s) => s?.toLowerCase() ?? "");
  if (labels.some((l) => l === "upsell" || l === "parking" || l === "add-on" || l === "merchandise")) return true;
  return /\bparking\b|\bshuttle pass\b|\bpremium (seating|club) access\b|\bgift card\b/i.test(name);
}

function pickImage(images: TmEvent["images"]) {
  const usable = (images ?? []).filter((i) => !i.fallback);
  const wide = usable.filter((i) => i.ratio === "16_9" && (i.width ?? 0) >= 500 && (i.width ?? 0) <= 1200);
  return (wide[0] ?? usable.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0])?.url;
}

/** Ticketmaster segment/genre → our category. Undefined when unclear; the classifier decides. */
export function ticketmasterCategory(cls: NonNullable<TmEvent["classifications"]>[number] | undefined): CategoryId | undefined {
  const segment = cls?.segment?.name?.toLowerCase();
  const genre = cls?.genre?.name?.toLowerCase() ?? "";
  if (genre.includes("comedy")) return "comedy";
  if (genre.includes("family") || genre.includes("children")) return "family";
  if (genre.includes("fairs") || genre.includes("festival")) return "festivals-fairs";
  if (genre.includes("food") || genre.includes("drink")) return "food-drink";
  if (genre.includes("film")) return "film";
  switch (segment) {
    case "music":
      return "music";
    case "sports":
      return "sports";
    case "arts & theatre":
      return "arts-theatre";
    case "film":
      return "film";
    default:
      return undefined;
  }
}
