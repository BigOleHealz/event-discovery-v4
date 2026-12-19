import type { RenderedVenuePage } from "../adapters/rendered-venues";

/*
 * Philadelphia venue pages whose event lists need JavaScript. Grouped by the seed's
 * source ids so each family has its own kill switch. Coordinates match the seed venues.
 */

/** AXS / Seated venue sites. */
export const AXS_VENUES: RenderedVenuePage[] = [
  {
    name: "Union Transfer",
    url: "https://utphilly.com/calendar",
    address: "1026 Spring Garden St",
    lat: 39.9617,
    lng: -75.1549,
    defaultCategoryId: "music",
  },
];

/** Etix / Rockhouse WordPress venue sites. */
export const ETIX_VENUES: RenderedVenuePage[] = [
  {
    name: "Johnny Brenda's",
    url: "https://johnnybrendas.com/",
    address: "1201 N Frankford Ave",
    lat: 39.9688,
    lng: -75.1345,
    defaultCategoryId: "music",
  },
];

/** Ensemble Arts Philly: Kimmel Center, Academy of Music and Miller Theater. */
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
