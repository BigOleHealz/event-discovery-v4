import { CATEGORY_IDS } from "@event-discovery/db/categories";
import { MAX_ARTIST_NAME } from "@event-discovery/db/types";
import { z } from "zod";
import { milesToKm } from "./filters";
import { parseFilterParams, type FilterParams } from "./event-search";

/** Default "For you" radius when the distance filter is off. */
export const FOR_YOU_RADIUS_KM = milesToKm(15);

export const interestsBodySchema = z.object({
  categoryIds: z.array(z.enum(CATEGORY_IDS)).max(CATEGORY_IDS.length),
});

/** One artist to add or remove. */
export const artistBodySchema = z.object({
  name: z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(MAX_ARTIST_NAME)),
});

export const rsvpBodySchema = z.object({
  status: z.enum(["going", "interested"]).nullable(),
});

export const eventIdSchema = z.uuid();

export type RecommendationQuery = FilterParams & {
  near: { lng: number; lat: number; radiusKm: number };
  limit?: number;
};

/**
 * Parses `/api/recommendations?near=lng,lat&radiusKm=24&limit=20`, plus the same
 * `categories`, `from`, `to`, `timeOfDay` and `tz` filters as `/api/events`.
 */
export function parseRecommendationQuery(
  params: URLSearchParams,
): { ok: true; query: RecommendationQuery } | { ok: false; error: string } {
  const parts = (params.get("near") ?? "").split(",");
  const [lng, lat] = parts.map(Number);
  if (parts.length !== 2 || !inRange(lng, 180) || !inRange(lat, 90)) {
    return { ok: false, error: "near must be lng,lat" };
  }
  const radiusKm = params.has("radiusKm") ? Number(params.get("radiusKm")) : FOR_YOU_RADIUS_KM;
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > 500) {
    return { ok: false, error: "radiusKm must be between 0 and 500" };
  }
  const limit = params.has("limit") ? Number(params.get("limit")) : undefined;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50)) {
    return { ok: false, error: "limit must be an integer from 1 to 50" };
  }
  const filters = parseFilterParams(params);
  if (!filters.ok) return filters;
  return { ok: true, query: { ...filters.filters, near: { lng: lng!, lat: lat!, radiusKm }, limit } };
}

function inRange(n: number | undefined, max: number): boolean {
  return n !== undefined && Number.isFinite(n) && Math.abs(n) <= max;
}
