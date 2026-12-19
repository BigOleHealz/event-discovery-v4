import type { HttpClient } from "../lib/http";

export type GeoPoint = { lat: number; lng: number; formattedAddress?: string; postalCode?: string };

export type Geocoder = (query: string) => Promise<GeoPoint | null>;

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
    if (body.status !== "OK") throw new Error(`Geocoding API: ${body.status}${body.error_message ? ` (${body.error_message})` : ""}`);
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
