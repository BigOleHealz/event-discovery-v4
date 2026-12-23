import type { CategoryId } from "./categories";

/** Owns the sample events. Only `pnpm db:seed` creates it, so it never appears on a live database. */
export const SAMPLE_SOURCE = { id: "seed", name: "Sample data for local testing", kind: "seed", enabled: true } as const;

/** Event sources from docs/philadelphia-sources.md. Tier 3 starts disabled pending a terms-of-service decision. */
export const SEED_SOURCES = [
  { id: "ticketmaster", name: "Ticketmaster Discovery API", kind: "api", baseUrl: "https://app.ticketmaster.com/discovery/v2/", enabled: true },
  { id: "phila-gov-calendars", name: "phila.gov calendars API", kind: "ical", baseUrl: "https://developer.phila.gov/api-docs/phila/calendars/v1", enabled: true },
  { id: "free-library", name: "Free Library of Philadelphia", kind: "rss", baseUrl: "https://libwww.freelibrary.org/rss/rssmenu.cfm", enabled: true },
  { id: "jsonld-venues", name: "Venue sites with schema.org Event JSON-LD", kind: "jsonld", enabled: true },
  { id: "etix-venues", name: "Rockhouse venue sites (Etix): JSON-LD on event pages", kind: "jsonld", enabled: true },
  { id: "axs-venues", name: "AEG Presents venue calendars (AXS)", kind: "api", enabled: true },
  { id: "ensemble-arts", name: "Ensemble Arts Philly", kind: "stagehand", baseUrl: "https://www.ensembleartsphilly.org/tickets-and-events", enabled: false },
  { id: "city-winery", name: "City Winery Philadelphia", kind: "api", baseUrl: "https://citywinery.com/pages/events/philadelphia", enabled: true },
  { id: "penn-museum", name: "Penn Museum", kind: "html", baseUrl: "https://www.penn.museum/calendar", enabled: true },
  { id: "colonial-theatre", name: "The Colonial Theatre, Phoenixville", kind: "api", baseUrl: "https://thecolonialtheatre.com/full-calendar-of-events/", enabled: true },
  { id: "rendered-venues", name: "Venue pages read by Claude after rendering", kind: "stagehand", enabled: true },
  { id: "wkdu-philly-haps", name: "WKDU Philly Haps", kind: "html", baseUrl: "https://wkdu.org/phillyhaps", enabled: false },
  { id: "visit-philly-weekly", name: "Visit Philly This Week & Weekend", kind: "html", baseUrl: "https://www.visitphilly.com/uwishunu/things-to-do-in-philadelphia-this-week-weekend/", enabled: false },
  { id: "seatgeek", name: "SeatGeek API", kind: "api", baseUrl: "https://api.seatgeek.com/2/", enabled: false },
  { id: "eventbrite-city", name: "Eventbrite city pages", kind: "jsonld", enabled: false },
  { id: "dice-city", name: "DICE Philadelphia", kind: "html", enabled: false },
  { id: "luma-city", name: "Luma Philadelphia", kind: "jsonld", enabled: false },
] as const;

/** Real Philadelphia venues with approximate coordinates. */
export const SEED_VENUES = {
  undergroundArts: { name: "Underground Arts", address: "1200 Callowhill St", lat: 39.9591, lng: -75.1582 },
  johnnyBrendas: { name: "Johnny Brenda's", address: "1201 N Frankford Ave", lat: 39.9688, lng: -75.1345 },
  unionTransfer: { name: "Union Transfer", address: "1026 Spring Garden St", lat: 39.9617, lng: -75.1549 },
  fillmore: { name: "The Fillmore Philadelphia", address: "29 E Allen St", lat: 39.9658, lng: -75.135 },
  kimmel: { name: "Kimmel Center", address: "300 S Broad St", lat: 39.9465, lng: -75.1653 },
  arena: { name: "Sports Complex arena", address: "3601 S Broad St", lat: 39.9012, lng: -75.172 },
  ballpark: { name: "Citizens Bank Park", address: "1 Citizens Bank Way", lat: 39.9061, lng: -75.1665 },
  freeLibrary: { name: "Parkway Central Library", address: "1901 Vine St", lat: 39.9597, lng: -75.1712 },
  lovePark: { name: "LOVE Park", address: "1599 John F Kennedy Blvd", lat: 39.9541, lng: -75.1653 },
  artMuseum: { name: "Philadelphia Museum of Art", address: "2600 Benjamin Franklin Pkwy", lat: 39.9656, lng: -75.181 },
  readingTerminal: { name: "Reading Terminal Market", address: "1136 Arch St", lat: 39.9533, lng: -75.159 },
  helium: { name: "Helium Comedy Club", address: "2031 Sansom St", lat: 39.9512, lng: -75.1746 },
  boathouseRow: { name: "Boathouse Row", address: "1 Boathouse Row", lat: 39.969, lng: -75.187 },
  franklin: { name: "The Franklin Institute", address: "222 N 20th St", lat: 39.9582, lng: -75.1731 },
  conventionCenter: { name: "Pennsylvania Convention Center", address: "1101 Arch St", lat: 39.955, lng: -75.16 },
} as const;

type SeedEvent = {
  key: string;
  title: string;
  categoryId: CategoryId;
  venue: keyof typeof SEED_VENUES;
  /** Days from today and local hour (America/New_York) the event starts. */
  day: number;
  hour: number;
  hours: number;
  price?: [number, number];
};

/** Made-up events at real venues, always dated relative to "now" so the map is never empty. */
export const SEED_EVENTS: SeedEvent[] = [
  { key: "indie-night", title: "Sample: Indie rock triple bill", categoryId: "music", venue: "johnnyBrendas", day: 0, hour: 20, hours: 3, price: [18, 22] },
  { key: "dj-set", title: "Sample: Late-night house DJ set", categoryId: "nightlife", venue: "undergroundArts", day: 1, hour: 22, hours: 4, price: [15, 25] },
  { key: "touring-band", title: "Sample: Touring band, all ages", categoryId: "music", venue: "unionTransfer", day: 2, hour: 19, hours: 3, price: [30, 45] },
  { key: "arena-show", title: "Sample: Arena pop concert", categoryId: "music", venue: "fillmore", day: 5, hour: 20, hours: 3, price: [55, 150] },
  { key: "orchestra", title: "Sample: Symphony orchestra matinee", categoryId: "arts-theatre", venue: "kimmel", day: 3, hour: 14, hours: 2, price: [35, 120] },
  { key: "hockey", title: "Sample: Pro hockey home game", categoryId: "sports", venue: "arena", day: 4, hour: 19, hours: 3, price: [40, 200] },
  { key: "baseball", title: "Sample: Exhibition baseball game", categoryId: "sports", venue: "ballpark", day: 9, hour: 13, hours: 3, price: [20, 90] },
  { key: "author-talk", title: "Sample: Author talk and signing", categoryId: "education-talks", venue: "freeLibrary", day: 1, hour: 18, hours: 2, price: [0, 0] },
  { key: "story-time", title: "Sample: Family story time", categoryId: "family", venue: "freeLibrary", day: 2, hour: 10, hours: 1, price: [0, 0] },
  { key: "winter-market", title: "Sample: Holiday market", categoryId: "festivals-fairs", venue: "lovePark", day: 0, hour: 11, hours: 9, price: [0, 0] },
  { key: "museum-late", title: "Sample: Museum late night", categoryId: "arts-theatre", venue: "artMuseum", day: 6, hour: 17, hours: 4, price: [25, 25] },
  { key: "food-tour", title: "Sample: Market food tasting tour", categoryId: "food-drink", venue: "readingTerminal", day: 3, hour: 11, hours: 2, price: [45, 45] },
  { key: "standup", title: "Sample: Stand-up showcase", categoryId: "comedy", venue: "helium", day: 1, hour: 19, hours: 2, price: [20, 30] },
  { key: "river-run", title: "Sample: Saturday 5K river run", categoryId: "outdoors-fitness", venue: "boathouseRow", day: 7, hour: 8, hours: 2, price: [0, 0] },
  { key: "science-night", title: "Sample: Science after hours", categoryId: "education-talks", venue: "franklin", day: 8, hour: 18, hours: 3, price: [30, 30] },
  { key: "tech-meetup", title: "Sample: Startup and tech meetup", categoryId: "tech-business", venue: "conventionCenter", day: 4, hour: 18, hours: 2, price: [0, 0] },
  { key: "film-screening", title: "Sample: Outdoor film screening", categoryId: "film", venue: "lovePark", day: 10, hour: 18, hours: 2, price: [0, 0] },
  { key: "volunteer", title: "Sample: Neighbourhood clean-up", categoryId: "community", venue: "boathouseRow", day: 12, hour: 9, hours: 3, price: [0, 0] },
];
