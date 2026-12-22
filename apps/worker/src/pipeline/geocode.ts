import type { HttpClient } from "../lib/http";

export type GeoPoint = { lat: number; lng: number; formattedAddress?: string; postalCode?: string };

export type Geocoder = (query: string) => Promise<GeoPoint | null>;

/** Google won't answer any more lookups in this run: the daily limit is used up, or the key was refused. */
export class GeocodingUnavailable extends Error {
  constructor(
    message: string,
    readonly reason: "limit" | "refused",
  ) {
    super(message);
  }
}

/**
 * Stop asking after `max` lookups, or as soon as Google says no. Venues left over have no
 * coordinates yet, so the next run picks them up: a big first import spreads over several days.
 */
export function limitGeocoder(geocode: Geocoder, max: number) {
  let used = 0;
  let stopped: GeocodingUnavailable | undefined;
  const limited: Geocoder = async (query) => {
    if (!stopped && used >= max) stopped = new GeocodingUnavailable(`reached this run's limit of ${max} lookups`, "limit");
    if (stopped) throw stopped;
    used++;
    try {
      return await geocode(query);
    } catch (err) {
      if (err instanceof GeocodingUnavailable) stopped = err;
      throw err;
    }
  };
  return { geocode: limited, used: () => used, stopped: () => stopped };
}

/** Philadelphia City Hall and how far from it a result may be before we distrust it. */
export const SERVICE_AREA = { lat: 39.9526, lng: -75.1652, radiusKm: 60 };

/**
 * Google Geocoding API, biased to the Philadelphia area. Results outside the
 * service area are dropped: "Richmond Library" must not land in Virginia.
 * Returns undefined when no key is configured.
 */
export function googleGeocoder(http: HttpClient, apiKey = process.env.GOOGLE_GEOCODING_API_KEY): Geocoder | undefined {
  if (!apiKey) return undefined;
  return async (query) => {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.search = new URLSearchParams({
      address: query,
      key: apiKey,
      region: "us",
      bounds: "39.80,-75.45|40.20,-74.90",
    }).toString();
    const body = await http.json<GoogleResponse>(url.toString());
    if (body.status === "ZERO_RESULTS") return null;
    if (body.status !== "OK") {
      const message = `Geocoding API: ${body.status}${body.error_message ? ` (${body.error_message})` : ""}`;
      if (body.status === "OVER_QUERY_LIMIT" || body.status === "OVER_DAILY_LIMIT") throw new GeocodingUnavailable(message, "limit");
      if (body.status === "REQUEST_DENIED") throw new GeocodingUnavailable(message, "refused");
      throw new Error(message);
    }
    for (const r of body.results ?? []) {
      const { lat, lng } = r.geometry.location;
      if (distanceKm(lat, lng, SERVICE_AREA.lat, SERVICE_AREA.lng) > SERVICE_AREA.radiusKm) continue;
      const postalCode = r.address_components?.find((c) => c.types.includes("postal_code"))?.long_name;
      return { lat, lng, formattedAddress: r.formatted_address, postalCode };
    }
    return null;
  };
}

type GoogleResponse = {
  status: string;
  error_message?: string;
  results?: {
    formatted_address?: string;
    geometry: { location: { lat: number; lng: number } };
    address_components?: { long_name: string; types: string[] }[];
  }[];
};

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

export function inServiceArea(lat: number, lng: number) {
  return distanceKm(lat, lng, SERVICE_AREA.lat, SERVICE_AREA.lng) <= SERVICE_AREA.radiusKm;
}
