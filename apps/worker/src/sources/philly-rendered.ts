import type { RenderedVenuePage } from "../adapters/rendered-venues";

/*
 * Philadelphia venue pages whose event lists need JavaScript and have no structured data,
 * so Claude reads them after rendering. Prefer a JSON-LD or feed source where a site has one:
 * Union Transfer and Johnny Brenda's started here and moved to cheaper, exact sources.
 */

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
