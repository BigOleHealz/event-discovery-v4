import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Database } from "./client";
import { events, venues } from "./schema";
import { DEFAULT_TIME_ZONE, hoursForTimeOfDay, type EventSearch, type MapEvent } from "./types";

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
  if (q.timeOfDay?.length) {
    const hours = hoursForTimeOfDay(q.timeOfDay);
    // Fewer than 24 hours selected means the filter actually narrows the results.
    if (hours.length < 24) {
      const tz = q.timeZone ?? DEFAULT_TIME_ZONE;
      filters.push(
        sql`extract(hour from ${events.startsAt} at time zone ${tz}) in (${sql.join(
          hours.map((h) => sql`${h}`),
          sql`, `,
        )})`,
      );
    }
  }
  if (q.near) {
    // Geography, so the radius is in real metres.
    filters.push(
      sql`ST_DWithin(${events.location}::geography, ST_SetSRID(ST_MakePoint(${q.near.lng}, ${q.near.lat}), 4326)::geography, ${q.near.radiusKm * 1000})`,
    );
  }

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
