import { KM_PER_MILE, type BBox, type TimeOfDay } from "@event-discovery/db/types";

export type DatePreset = "any" | "today" | "tomorrow" | "weekend" | "week" | "custom";

export const DATE_PRESETS: { id: DatePreset; label: string }[] = [
  { id: "any", label: "Any time" },
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "weekend", label: "This weekend" },
  { id: "week", label: "Next 7 days" },
  { id: "custom", label: "Pick dates" },
];

/** Distances are shown in miles; the API, the database and `Filters.radiusKm` stay in kilometres. */
export const RADIUS_OPTIONS_MILES = [1, 3, 5, 10, 25] as const;

export const milesToKm = (miles: number) => miles * KM_PER_MILE;

/** "1 mile", "5 miles". */
export function formatMiles(km: number): string {
  const miles = Math.round(km / KM_PER_MILE);
  return `${miles} ${miles === 1 ? "mile" : "miles"}`;
}

export type Point = { lat: number; lng: number };

export type Filters = {
  /** Empty means every category. */
  categories: string[];
  datePreset: DatePreset;
  /** `yyyy-mm-dd`, used when `datePreset` is "custom". Either end may be empty. */
  customFrom: string;
  customTo: string;
  /** Empty means any time of day. */
  times: TimeOfDay[];
  /** Null means anywhere on the map. */
  radiusKm: number | null;
};

export const DEFAULT_FILTERS: Filters = {
  categories: [],
  datePreset: "any",
  customFrom: "",
  customTo: "",
  times: [],
  radiusKm: null,
};

export function activeFilterCount(f: Filters): number {
  return (
    (f.categories.length ? 1 : 0) +
    (f.datePreset !== "any" ? 1 : 0) +
    (f.times.length ? 1 : 0) +
    (f.radiusKm !== null ? 1 : 0)
  );
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, -1);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Parses `yyyy-mm-dd` as a local calendar day; null when blank or invalid. */
function localDay(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The date window for a preset, in the viewer's local time. `from` matches events still
 * running at that moment, `to` matches events starting by then. Both are undefined for "any".
 */
export function dateRange(f: Pick<Filters, "datePreset" | "customFrom" | "customTo">, now: Date) {
  let from: Date | undefined;
  let to: Date | undefined;
  switch (f.datePreset) {
    case "any":
      break;
    case "today":
      from = now;
      to = endOfDay(now);
      break;
    case "tomorrow":
      from = startOfDay(addDays(now, 1));
      to = endOfDay(from);
      break;
    case "weekend": {
      // Friday 5pm through Sunday night; if it's already the weekend, from now on.
      const dow = now.getDay(); // 0 = Sunday
      const friday = addDays(now, dow === 0 ? -2 : 5 - dow);
      const sunday = addDays(friday, 2);
      const fridayEvening = new Date(friday.getFullYear(), friday.getMonth(), friday.getDate(), 17);
      from = now > fridayEvening ? now : fridayEvening;
      to = endOfDay(sunday);
      break;
    }
    case "week":
      from = now;
      to = endOfDay(addDays(now, 6));
      break;
    case "custom": {
      const a = localDay(f.customFrom);
      const b = localDay(f.customTo);
      if (a) from = a > now ? a : now;
      if (b) to = endOfDay(b);
      break;
    }
  }
  return { from, to };
}

/** Builds the `/api/events` query string for the visible map area and the current filters. */
export function buildEventQuery(args: {
  bbox: BBox;
  filters: Filters;
  /** Centre for the distance filter. */
  center: Point;
  now: Date;
  timeZone: string;
}): string {
  const { bbox, filters, center, now, timeZone } = args;
  const q = new URLSearchParams();
  q.set("bbox", bbox.map((n) => n.toFixed(5)).join(","));
  setFilterParams(q, filters, now, timeZone);
  if (filters.radiusKm !== null) {
    q.set("near", `${center.lng.toFixed(5)},${center.lat.toFixed(5)}`);
    q.set("radiusKm", String(filters.radiusKm));
  }
  return q.toString();
}

/** Builds the `/api/recommendations` query: the same filters, around `center` within `radiusKm`. */
export function buildRecommendationQuery(args: {
  filters: Filters;
  center: Point;
  radiusKm: number;
  now: Date;
  timeZone: string;
}): string {
  const { filters, center, radiusKm, now, timeZone } = args;
  const q = new URLSearchParams();
  q.set("near", `${center.lng.toFixed(5)},${center.lat.toFixed(5)}`);
  q.set("radiusKm", String(radiusKm));
  setFilterParams(q, filters, now, timeZone);
  return q.toString();
}

/** Category, date and time-of-day params, shared by both queries. */
function setFilterParams(q: URLSearchParams, filters: Filters, now: Date, timeZone: string) {
  if (filters.categories.length) q.set("categories", filters.categories.join(","));
  const { from, to } = dateRange(filters, now);
  if (from) q.set("from", from.toISOString());
  if (to) q.set("to", to.toISOString());
  if (filters.times.length) {
    q.set("timeOfDay", filters.times.join(","));
    q.set("tz", timeZone);
  }
}

/** A bounding box around a point, wide enough to contain a circle of `radiusKm`. */
export function bboxAround(p: Point, radiusKm: number): BBox {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos((p.lat * Math.PI) / 180));
  return [p.lng - dLng, p.lat - dLat, p.lng + dLng, p.lat + dLat];
}
