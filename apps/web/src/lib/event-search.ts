import { bboxSchema, isTimeOfDay, type EventSearch, type TimeOfDay } from "@event-discovery/db/types";
import { isCategoryId } from "@event-discovery/db/categories";
import { hasKeywords, MAX_KEYWORDS_LENGTH } from "./filters";

export type ParseResult = { ok: true; search: EventSearch } | { ok: false; error: string };

/**
 * Parses `/api/events` query params:
 * `bbox=west,south,east,north` (required), `categories=music,comedy`,
 * `from` / `to` (ISO dates), `timeOfDay=morning,evening` with `tz` (IANA zone),
 * `near=lng,lat` with `radiusKm`, `q` (keywords), `limit`.
 */
export function parseEventSearch(params: URLSearchParams): ParseResult {
  const rawBbox = params.get("bbox");
  if (!rawBbox) return { ok: false, error: "bbox is required (west,south,east,north)" };
  const bbox = bboxSchema.safeParse(rawBbox.split(",").map(Number));
  if (!bbox.success) return { ok: false, error: "bbox must be four numbers: west,south,east,north" };

  const common = parseFilterParams(params);
  if (!common.ok) return common;
  const { categoryIds, from, to, timeOfDay, timeZone } = common.filters;

  let near: EventSearch["near"];
  const rawNear = params.get("near");
  if (rawNear) {
    const [lng, lat] = rawNear.split(",").map(Number);
    const radiusKm = Number(params.get("radiusKm"));
    if (rawNear.split(",").length !== 2 || !isCoord(lng, 180) || !isCoord(lat, 90)) {
      return { ok: false, error: "near must be lng,lat" };
    }
    if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 500) {
      return { ok: false, error: "radiusKm must be a number between 0 and 500 when near is set" };
    }
    near = { lng, lat, radiusKm };
  }

  const keywords = params.get("q")?.trim() || undefined;
  if (keywords && (keywords.length > MAX_KEYWORDS_LENGTH || !hasKeywords(keywords))) {
    return { ok: false, error: `q must contain a letter or number and be at most ${MAX_KEYWORDS_LENGTH} characters` };
  }

  const limit = params.get("limit") ? Number(params.get("limit")) : undefined;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    return { ok: false, error: "limit must be a positive integer" };
  }

  return { ok: true, search: { bbox: bbox.data, categoryIds, from, to, timeOfDay, timeZone, near, keywords, limit } };
}

export type FilterParams = Pick<EventSearch, "categoryIds" | "from" | "to" | "timeOfDay" | "timeZone">;

/**
 * The filter params shared by `/api/events` and `/api/recommendations`:
 * `categories`, `from`, `to`, `timeOfDay` and `tz`.
 */
export function parseFilterParams(
  params: URLSearchParams,
): { ok: true; filters: FilterParams } | { ok: false; error: string } {
  const categoryIds = params.get("categories")?.split(",").filter(Boolean);
  const unknown = categoryIds?.filter((c) => !isCategoryId(c));
  if (unknown?.length) return { ok: false, error: `unknown categories: ${unknown.join(", ")}` };

  const from = parseDate(params.get("from"));
  const to = parseDate(params.get("to"));
  if (from === "invalid" || to === "invalid") return { ok: false, error: "from/to must be ISO dates" };

  const timeOfDayIds = params.get("timeOfDay")?.split(",").filter(Boolean);
  const badTimes = timeOfDayIds?.filter((t) => !isTimeOfDay(t));
  if (badTimes?.length) return { ok: false, error: `unknown timeOfDay: ${badTimes.join(", ")}` };
  const timeOfDay = timeOfDayIds as TimeOfDay[] | undefined;

  const timeZone = params.get("tz") || undefined;
  if (timeZone && !isTimeZone(timeZone)) return { ok: false, error: "tz must be an IANA time zone" };

  return { ok: true, filters: { categoryIds, from, to, timeOfDay, timeZone } };
}

function parseDate(v: string | null): Date | undefined | "invalid" {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}

function isCoord(n: number | undefined, max: number): n is number {
  return n !== undefined && Number.isFinite(n) && Math.abs(n) <= max;
}

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
