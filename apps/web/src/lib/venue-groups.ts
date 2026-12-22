import type { EventSummary } from "@event-discovery/db/types";

export type VenueGroup = {
  /** Coordinates rounded to ~1 m, shared by every event in the group. */
  key: string;
  lat: number;
  lng: number;
  venueName: string | null;
  events: EventSummary[];
};

export function locationKey(e: Pick<EventSummary, "lat" | "lng">): string {
  return `${e.lat.toFixed(5)},${e.lng.toFixed(5)}`;
}

/** Groups events that sit at the same spot, so a venue with many events gets one pin. Order follows first appearance. */
export function groupByLocation(events: EventSummary[]): VenueGroup[] {
  const groups = new Map<string, VenueGroup>();
  for (const e of events) {
    const key = locationKey(e);
    const g = groups.get(key);
    if (g) g.events.push(e);
    else groups.set(key, { key, lat: e.lat, lng: e.lng, venueName: e.venueName, events: [e] });
  }
  return [...groups.values()];
}

/** The category colour when every event at the venue shares one, else null (use a neutral colour). */
export function sharedCategory(g: VenueGroup): string | null {
  const first = g.events[0]?.categoryId;
  return first && g.events.every((e) => e.categoryId === first) ? first : null;
}
