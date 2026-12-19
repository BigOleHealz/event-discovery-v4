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

export type EventSearch = {
  bbox: BBox;
  categoryIds?: string[];
  from?: Date;
  to?: Date;
  limit?: number;
};

/** What the map API returns for each pin. */
export type MapEvent = {
  id: string;
  title: string;
  description: string | null;
  categoryId: string;
  startsAt: string;
  endsAt: string | null;
  lat: number;
  lng: number;
  venueName: string | null;
  venueAddress: string | null;
  url: string | null;
  imageUrl: string | null;
  priceMin: string | null;
  priceMax: string | null;
  currency: string | null;
};
