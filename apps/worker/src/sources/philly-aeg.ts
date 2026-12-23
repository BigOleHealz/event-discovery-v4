import type { CategoryId } from "@event-discovery/db/categories";
import { MUSIC_VENUE_RULES } from "./philly-venues";

export type AegVenue = {
  name: string;
  /** The venue site's own calendar data (find it in the browser's network tab: `json/events/<id>/events.json`). */
  feedUrl: string;
  /** "html" when `feedUrl` is the venue's own event list page, for AEG sites that publish no JSON file. */
  format?: "json" | "html";
  /** Venue site; event links point at its detail pages. */
  siteUrl: string;
  address: string;
  city?: string;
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
  {
    name: "Keswick Theatre",
    feedUrl: "https://www.keswicktheatre.com/events/all",
    format: "html",
    siteUrl: "https://www.keswicktheatre.com",
    address: "291 N Keswick Ave",
    city: "Glenside",
    lat: 40.1064,
    lng: -75.1476,
    defaultCategoryId: "music",
    ruleCategories: [...MUSIC_VENUE_RULES, "film"],
    note: "An older AEG site: no JSON file, but the list page is plain HTML with 45 shows, 2026-12-23. In Glenside, inside the service area.",
  },
];
