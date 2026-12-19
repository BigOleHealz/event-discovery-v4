import type { CategoryId } from "@event-discovery/db/categories";

export type VenuePage = {
  name: string;
  /** Page whose HTML carries schema.org Event JSON-LD (usually the venue's events page). */
  url: string;
  extraUrls?: string[];
  /** Fallbacks when the page's Event objects omit location. */
  address?: string;
  lat?: number;
  lng?: number;
  /** Forces a category for every event at this venue (e.g. a comedy club). */
  categoryId?: CategoryId;
  /** Used when neither the page nor the keyword rules give a category (e.g. music for a music venue). */
  defaultCategoryId?: CategoryId;
  enabled?: boolean;
  /** Free-text note: how it was checked and when. */
  note?: string;
};

/**
 * Philadelphia venues crawled by the JSON-LD adapter. Only add a venue after
 * checking that its page actually has Event JSON-LD; pages without it just
 * return zero events. Override this list per deploy through `sources.config.venues`.
 */
export const PHILLY_JSONLD_VENUES: VenuePage[] = [
  {
    name: "Underground Arts",
    url: "https://undergroundarts.org/",
    address: "1200 Callowhill St",
    // Corner of 12th and Callowhill, estimated by hand; `pnpm worker --regeocode-venues` corrects it.
    lat: 39.9591,
    lng: -75.1582,
    defaultCategoryId: "music",
    note: "64 Event objects on the homepage, checked in a browser 2026-12-19. www. redirects to the bare domain.",
  },
];
