import type { CategoryId } from "@event-discovery/db/categories";

export const MUSIC_VENUE_RULES: CategoryId[] = ["nightlife", "comedy"];

export type VenuePage = {
  name: string;
  /** Page whose HTML carries schema.org Event JSON-LD (usually the venue's events page). */
  url: string;
  extraUrls?: string[];
  /**
   * When the list page has no JSON-LD but each event's own page does: a regular expression
   * matched against the list page's links to pick the event pages to read.
   */
  detailLinks?: string;
  /** Cap on event pages read per run (default 80). */
  maxDetailPages?: number;
  /** Fallbacks when the page's Event objects omit location. */
  address?: string;
  lat?: number;
  lng?: number;
  /** Forces a category for every event at this venue (e.g. a comedy club). */
  categoryId?: CategoryId;
  /** Used when neither the page nor the keyword rules give a category (e.g. music for a music venue). */
  defaultCategoryId?: CategoryId;
  /** Keyword-rule categories allowed to override the default here (band names trip the others). */
  ruleCategories?: CategoryId[];
  /** The site writes price 0 when it has no price, so 0 means unknown, not free. */
  zeroPriceUnknown?: boolean;
  /** Leaves out events whose title or place name matches this regular expression (any case), such as online ones. */
  skip?: string;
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
  {
    name: "MilkBoy Philly",
    url: "https://milkboyphilly.com/",
    address: "1100 Chestnut St",
    lat: 39.9502,
    lng: -75.1587,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
    note: "62 Event objects on the homepage (Tixr WordPress plugin), 2026-12-19.",
  },
  {
    name: "Ardmore Music Hall",
    url: "https://ardmoremusichall.com/calendar/",
    address: "23 E Lancaster Ave",
    lat: 40.0075,
    lng: -75.2901,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
    note: "50 Event objects on the calendar page (Tixr), 2026-12-19. In Ardmore, inside the service area.",
  },
  {
    name: "Chris' Jazz Cafe",
    url: "https://www.chrisjazzcafe.com/events",
    detailLinks: "^https://www\\.chrisjazzcafe\\.com/events/\\d+",
    address: "1421 Sansom St",
    lat: 39.9502,
    lng: -75.1645,
    categoryId: "music",
    note: "SeatEngine site: Event JSON-LD on each event page, one object per set. 56 event pages listed, 2026-12-19.",
  },
  {
    name: "Helium Comedy Club",
    url: "https://philadelphia.heliumcomedy.com/events",
    detailLinks: "^https://philadelphia\\.heliumcomedy\\.com/events/\\d+",
    address: "2031 Sansom St",
    lat: 39.9514,
    lng: -75.1743,
    categoryId: "comedy",
    note: "SeatEngine site, like Chris' Jazz Cafe. 78 event pages listed, 2026-12-19.",
  },
  {
    name: "Wilma Theater",
    url: "https://wilmatheater.org/event/",
    detailLinks: "^https://wilmatheater\\.org/event/(?!feed/)[^/?#]+/$",
    address: "265 S Broad St",
    lat: 39.9473,
    lng: -75.1646,
    defaultCategoryId: "arts-theatre",
    note: "Each show page has one TheaterEvent per performance (13 for The Animal Farm Project), 2026-12-19.",
  },
  {
    name: "Schuylkill Center",
    url: "https://schuylkillcenter.org/events/",
    // Twelve events a page, so four pages cover about three months.
    extraUrls: [2, 3, 4].map((n) => `https://schuylkillcenter.org/events/list/page/${n}/`),
    address: "8480 Hagy's Mill Rd",
    lat: 40.0601,
    lng: -75.2448,
    defaultCategoryId: "family",
    note: "Nature centre: hikes, workdays and children's programs. 36 Event objects on the first three pages, 2026-12-23.",
  },
  {
    name: "Scott Arboretum",
    url: "https://www.scottarboretum.org/calendar/list/",
    // Twelve events a page. A page past the last one is empty, not an error.
    extraUrls: [2, 3, 4].map((n) => `https://www.scottarboretum.org/calendar/list/page/${n}/`),
    address: "500 College Ave",
    lat: 39.9061,
    lng: -75.3523,
    defaultCategoryId: "education-talks",
    // Its garden tours would otherwise count as music ("tour").
    ruleCategories: ["family", "outdoors-fitness"],
    skip: "^virtual\\b|\\bmembers[- ]only\\b",
    note: "Swarthmore garden: tours, talks, workshops, children's sessions. 37 Event objects on four pages, 2026-12-23. No terms page; robots.txt allows everything.",
  },
];

/**
 * Rockhouse WordPress venue sites (tickets on Etix). The list pages carry no JSON-LD but each
 * event page has one Event object, so the crawler follows the event links.
 */
export const PHILLY_ROCKHOUSE_VENUES: VenuePage[] = [
  {
    name: "Johnny Brenda's",
    url: "https://johnnybrendas.com/events/",
    detailLinks: "^https://johnnybrendas\\.com/event/",
    address: "1201 N Frankford Ave",
    lat: 39.9691,
    lng: -75.1344,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
    zeroPriceUnknown: true,
    note: "45 event pages listed, 2026-12-19. www. redirects to the bare domain.",
  },
  {
    name: "Kung Fu Necktie",
    url: "https://kungfunecktie.com/events/",
    detailLinks: "^https://kungfunecktie\\.com/event/",
    address: "1250 N Front St",
    lat: 39.9698,
    lng: -75.136,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
    zeroPriceUnknown: true,
    note: "50 event pages listed, 2026-12-19. Two rooms (KFN and the main room) at one address.",
  },
];
