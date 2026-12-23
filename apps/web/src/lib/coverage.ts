import { milesToKm, type Point } from "./filters";

/** The one area the site has events for. More cities are issue #45. */
export const COVERED_AREA = {
  name: "Philadelphia",
  /** City Hall. */
  center: { lat: 39.9526, lng: -75.1652 } satisfies Point,
  /** Takes in the suburbs, Trenton and Wilmington, but not New York or Baltimore. */
  radiusKm: milesToKm(60),
};

/** Whether we could have events around this point. */
export function isCovered(p: Point): boolean {
  const rad = Math.PI / 180;
  const { center, radiusKm } = COVERED_AREA;
  const a =
    Math.sin(((p.lat - center.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) * Math.cos(center.lat * rad) * Math.sin(((p.lng - center.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a)) <= radiusKm;
}
