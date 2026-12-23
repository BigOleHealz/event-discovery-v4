import { z } from "zod";
import { CATEGORY_IDS } from "./categories";

/**
 * The shape every ingestion adapter produces. The worker validates each item
 * against this before geocoding, dedupe and upsert.
 */
export const normalizedEventSchema = z.object({
  sourceId: z.string().min(1),
  externalId: z.string().min(1),
  sourceUrl: z.url().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  /** Leave unset when the source has no category; the worker classifies it. */
  categoryId: z.enum(CATEGORY_IDS).optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional(),
  venue: z.object({
    name: z.string().min(1),
    address: z.string().optional(),
    city: z.string().optional(),
    region: z.string().optional(),
    postalCode: z.string().optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }),
  url: z.url().optional(),
  imageUrl: z.url().optional(),
  priceMin: z.number().nonnegative().optional(),
  priceMax: z.number().nonnegative().optional(),
  currency: z.string().length(3).optional(),
  status: z.enum(["scheduled", "cancelled", "postponed"]).optional(),
  /** Who plays, when the source says so apart from the title. The worker also reads music titles. */
  performers: z.array(z.string()).optional(),
  raw: z.unknown().optional(),
});

export type NormalizedEvent = z.infer<typeof normalizedEventSchema>;

/** Bounding box in degrees: west, south, east, north. */
export const bboxSchema = z
  .tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
  ])
  .refine(([, s, , n]) => s < n, "south must be below north");

export type BBox = z.infer<typeof bboxSchema>;

/** Time-of-day filter windows. Hours are local (0-23) in the search's time zone; `end` is exclusive and may wrap past midnight. */
export const TIME_OF_DAY = {
  morning: { label: "Morning", start: 5, end: 12 },
  afternoon: { label: "Afternoon", start: 12, end: 17 },
  evening: { label: "Evening", start: 17, end: 21 },
  night: { label: "Night", start: 21, end: 5 },
} as const;

export type TimeOfDay = keyof typeof TIME_OF_DAY;

export const TIME_OF_DAY_IDS = Object.keys(TIME_OF_DAY) as TimeOfDay[];

export function isTimeOfDay(v: string): v is TimeOfDay {
  return Object.hasOwn(TIME_OF_DAY, v);
}

/** The local start hours (0-23) covered by the given windows, ascending and de-duplicated. */
export function hoursForTimeOfDay(windows: readonly TimeOfDay[]): number[] {
  const hours = new Set<number>();
  for (const w of windows) {
    const { start, end } = TIME_OF_DAY[w];
    for (let h = start; h !== end; h = (h + 1) % 24) hours.add(h);
  }
  return [...hours].sort((a, b) => a - b);
}

/** The app stores and queries kilometres, and shows miles. */
export const KM_PER_MILE = 1.609344;

export type EventSearch = {
  bbox: BBox;
  categoryIds?: string[];
  /** Matches events still running at this time. Defaults to now. */
  from?: Date;
  /** Matches events that start at or before this time. */
  to?: Date;
  /** Only events starting within these windows of the day, in `timeZone`. */
  timeOfDay?: TimeOfDay[];
  /** IANA zone used for `timeOfDay`. Defaults to America/New_York. */
  timeZone?: string;
  /** Only events within `radiusKm` of this point. */
  near?: { lng: number; lat: number; radiusKm: number };
  /** Only events that match every one of these words; see `matchKeywords`. */
  keywords?: string;
  /** Defaults to, and is capped at, `MAX_SEARCH_EVENTS`. */
  limit?: number;
};

/**
 * Safety limit on one search. An `EventSummary` is about 65 bytes on the wire
 * once gzipped, so this is roughly 330 KB.
 */
export const MAX_SEARCH_EVENTS = 5000;

export const DEFAULT_TIME_ZONE = "America/New_York";

/** What a search returns for each event: enough for its pin and its list row, kept small for phones. */
export type EventSummary = {
  id: string;
  title: string;
  categoryId: string;
  startsAt: string;
  endsAt: string | null;
  lat: number;
  lng: number;
  venueName: string | null;
  priceMin: string | null;
  priceMax: string | null;
};

export type EventSearchResult = {
  /** Soonest first (with keywords, title and venue matches lead), at most `MAX_SEARCH_EVENTS`. */
  events: EventSummary[];
  /** How many events match, including any past the limit. */
  total: number;
};

/** One event in full, for the detail view. */
export type MapEvent = EventSummary & {
  description: string | null;
  venueAddress: string | null;
  url: string | null;
  imageUrl: string | null;
  currency: string | null;
};

/** One event on its own page, which also shows events that are no longer on the map. */
export type EventDetails = MapEvent & {
  status: "scheduled" | "cancelled" | "postponed" | "unlisted";
  /** The next times the same show is on at the same venue. */
  otherDates: EventSummary[];
};

/** A "For you" pick: a map event plus its rank score and why it was picked. */
export type RecommendedEvent = MapEvent & {
  distanceKm: number;
  /** 0..1, higher is better. */
  score: number;
  /** Short reasons shown under the title, e.g. "You like Low Cut Connie", "1.2 miles away". */
  reasons: string[];
};

/** Longest artist name we store. */
export const MAX_ARTIST_NAME = 80;

/** An artist with an upcoming event, offered while someone types a name. */
export type UpcomingArtist = { name: string; nextStartsAt: string };

export type RsvpStatus = "going" | "interested";

/** An event the user answered, for their own list. */
export type RsvpEvent = EventSummary & Pick<EventDetails, "venueAddress" | "status"> & { rsvp: RsvpStatus };
