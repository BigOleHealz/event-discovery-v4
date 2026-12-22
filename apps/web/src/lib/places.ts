import type { Point } from "./filters";

export type Place = { label: string; point: Point };

/** What `/api/places` tells the browser. */
export type PlaceSearchResult =
  | { status: "found"; place: Place }
  | { status: "notfound" }
  | { status: "busy" }
  | { status: "unavailable" };

const MAX_QUERY_LENGTH = 120;

/** Tidies a typed place so that small differences share one cached lookup. Null when unusable. */
export function normalizePlaceQuery(raw: string | null): string | null {
  const q = (raw ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return q.length >= 2 && q.length <= MAX_QUERY_LENGTH ? q : null;
}

type GoogleResponse = {
  status: string;
  results?: { formatted_address: string; geometry: { location: Point } }[];
};

/**
 * Looks a place up with Google's Geocoding API, preferring matches near Philadelphia but allowing
 * others. Null when nothing matches. Throws when Google refuses or fails, without the key in the message.
 */
export async function geocodePlace(query: string, apiKey: string, fetchFn: typeof fetch = fetch): Promise<Place | null> {
  const params = new URLSearchParams({
    address: query,
    key: apiKey,
    region: "us",
    bounds: "39.80,-75.45|40.20,-74.90",
  });
  const res = await fetchFn(`https://maps.googleapis.com/maps/api/geocode/json?${params}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Geocoding API responded ${res.status}`);
  const body = (await res.json()) as GoogleResponse;
  if (body.status === "ZERO_RESULTS") return null;
  const top = body.results?.[0];
  if (body.status !== "OK" || !top) throw new Error(`Geocoding API: ${body.status}`);
  const { lat, lng } = top.geometry.location;
  return { label: top.formatted_address, point: { lat, lng } };
}

/** Asks our own server, which holds the key. Never throws. */
export async function searchPlace(query: string): Promise<PlaceSearchResult> {
  try {
    const res = await fetch(`/api/places?${new URLSearchParams({ q: query })}`);
    if (res.status === 429) return { status: "busy" };
    if (res.status === 400) return { status: "notfound" };
    if (!res.ok) return { status: "unavailable" };
    const { place } = (await res.json()) as { place: Place | null };
    return place ? { status: "found", place } : { status: "notfound" };
  } catch {
    return { status: "unavailable" };
  }
}

export const PLACE_MESSAGES = {
  notfound: "Couldn't find that place",
  busy: "Too many searches. Try again in a minute.",
  unavailable: "Place search isn't available right now",
} as const;
