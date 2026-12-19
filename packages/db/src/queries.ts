import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Database } from "./client";
import { events, venues } from "./schema";
import type { EventSearch, MapEvent } from "./types";


/** Events inside the visible map area, soonest first. */
export async function findEventsInBounds(db: Database, q: EventSearch): Promise<MapEvent[]> {
  const [west, south, east, north] = q.bbox;
  const from = q.from ?? new Date();
  const filters = [
    sql`${events.location} && ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)`,
    eq(events.status, "scheduled"),
    // Include events that started earlier but are still running.
    sql`coalesce(${events.endsAt}, ${events.startsAt}) >= ${from.toISOString()}::timestamptz`,
  ];
  if (q.to) filters.push(lte(events.startsAt, q.to));
  if (q.categoryIds?.length) filters.push(inArray(events.categoryId, q.categoryIds));

  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      description: events.description,
      categoryId: events.categoryId,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      lat: sql<number>`ST_Y(${events.location})`,
      lng: sql<number>`ST_X(${events.location})`,
      venueName: venues.name,
      venueAddress: venues.address,
      url: events.url,
      imageUrl: events.imageUrl,
      priceMin: events.priceMin,
      priceMax: events.priceMax,
      currency: events.currency,
    })
    .from(events)
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(and(...filters))
    .orderBy(asc(events.startsAt))
    .limit(Math.min(q.limit ?? 500, 2000));

  return rows.map((r) => ({
    ...r,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt?.toISOString() ?? null,
  }));
}
