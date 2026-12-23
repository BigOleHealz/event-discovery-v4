import type { RenderedVenuePage } from "../adapters/rendered-venues";
import { MUSIC_VENUE_RULES } from "./philly-venues";

/*
 * Philadelphia venue pages whose event lists need JavaScript and have no structured data,
 * so Claude reads them after rendering. Prefer a JSON-LD or feed source where a site has one:
 * Union Transfer and Johnny Brenda's started here and moved to cheaper, exact sources.
 */

/**
 * Ensemble Arts Philly: Kimmel Center, Academy of Music and Miller Theater.
 * Not imported: their terms forbid automated access (issue 105), so ask before using this.
 */
export const ENSEMBLE_ARTS: RenderedVenuePage[] = [
  {
    name: "Ensemble Arts Philly",
    url: "https://www.ensembleartsphilly.org/tickets-and-events/calendar",
    address: "300 S Broad St",
    lat: 39.9465,
    lng: -75.1653,
    defaultCategoryId: "arts-theatre",
    places: {
      "Academy of Music": { name: "Academy of Music", address: "240 S Broad St" },
      "Miller Theater": { name: "Miller Theater", address: "250 S Broad St" },
      "Marian Anderson Hall": { name: "Kimmel Center", address: "300 S Broad St", lat: 39.9465, lng: -75.1653 },
      "Perelman Theater": { name: "Kimmel Center", address: "300 S Broad St", lat: 39.9465, lng: -75.1653 },
      "Kimmel": { name: "Kimmel Center", address: "300 S Broad St", lat: 39.9465, lng: -75.1653 },
    },
  },
];

/**
 * Venue pages with no structured data anywhere, read by Claude after rendering. Each was
 * checked for JSON-LD, an events feed and the JSON its page loads first (2026-12-19).
 * A venue with a `format` has its own exact parser instead.
 */
export const RENDERED_VENUES: RenderedVenuePage[] = [
  {
    name: "Arden Theatre",
    url: "https://ardentheatre.org/productions/",
    // Show pages carry the run dates; the ticketing site asks not to be crawled.
    detailLinks: "^https://ardentheatre\\.org/production/[^/?#]+/$",
    address: "40 N 2nd St",
    lat: 39.9512,
    lng: -75.1435,
    defaultCategoryId: "arts-theatre",
  },
  {
    name: "Suzanne Roberts Theatre",
    url: "https://philadelphiatheatrecompany.org/events-at-the-suzanne-roberts-theatre/",
    address: "480 S Broad St",
    lat: 39.9449,
    lng: -75.1654,
    defaultCategoryId: "arts-theatre",
  },
  {
    name: "PhilaMOCA",
    url: "https://www.philamoca.org/",
    format: "philamoca",
    address: "531 N 12th St",
    lat: 39.9624,
    lng: -75.1575,
    defaultCategoryId: "music",
    ruleCategories: MUSIC_VENUE_RULES,
  },
];
