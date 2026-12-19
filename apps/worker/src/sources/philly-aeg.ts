import type { CategoryId } from "@event-discovery/db/categories";
import { MUSIC_VENUE_RULES } from "./philly-venues";

export type AegVenue = {
  name: string;
  /** The venue site's own calendar data (find it in the browser's network tab: `json/events/<id>/events.json`). */
  feedUrl: string;
  /** Venue site; event links point at its detail pages. */
  siteUrl: string;
  address: string;
  lat: number;
  lng: number;
  categoryId?: CategoryId;
  defaultCategoryId?: CategoryId;
  ruleCategories?: CategoryId[];
  enabled?: boolean;
  note?: string;
};

/** AEG Presents / AXS venues in Philadelphia. Coordinates from the US Census geocoder, 2026-12-19. */
export const PHILLY_AEG_VENUES: AegVenue[] = [
  {
    name: "Union Transfer",
    feedUrl: "https://aegwebprod.blob.core.windows.net/json/events/289/events.json",
    siteUrl: "https://utphilly.com",
    address: "1026 Spring Garden St",
    lat: 39.9615,
    lng: -75.155,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
    note: "36 events in the feed on 2026-12-19.",
  },
  {
    name: "Franklin Music Hall",
    feedUrl: "https://aegwebprod.blob.core.windows.net/json/events/133/events.json",
    siteUrl: "https://www.franklinmusichall.com",
    address: "421 N 7th St",
    lat: 39.9593,
    lng: -75.1502,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
    note: "19 events in the feed on 2026-12-19.",
  },
];
