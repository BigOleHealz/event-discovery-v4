import { and, asc, eq, inArray, lte, notExists, sql } from "drizzle-orm";
import { isCategoryId } from "./categories";
import type { Database } from "./client";
import { matchKeywords } from "./keywords";
import { categoryAffinity, rankRecommendations, type Candidate, type InterestSignals } from "./recommend";
import { events, rsvps, userCategoryPrefs, venues } from "./schema";
import {
  DEFAULT_TIME_ZONE,
  hoursForTimeOfDay,
  MAX_SEARCH_EVENTS,
  type EventDetails,
  type EventSearch,
  type EventSearchResult,
  type MapEvent,
  type RecommendedEvent,
  type RsvpStatus,
} from "./types";

/** Events inside the visible map area, soonest first, with the true number of matches. */
export async function findEventsInBounds(db: Database, q: EventSearch): Promise<EventSearchResult> {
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
  const byTime = timeOfDayFilter(q.timeOfDay, q.timeZone);
  if (byTime) filters.push(byTime);
  if (q.near) {
    // Geography, so the radius is in real metres.
    filters.push(
      sql`ST_DWithin(${events.location}::geography, ST_SetSRID(ST_MakePoint(${q.near.lng}, ${q.near.lat}), 4326)::geography, ${q.near.radiusKm * 1000})`,
    );
  }

  const where = and(...filters);
  const limit = Math.min(q.limit ?? MAX_SEARCH_EVENTS, MAX_SEARCH_EVENTS);
  if (q.keywords !== undefined) {
    // Matched here rather than in Postgres, whose typo matching needs an extension (pg_trgm). There is
    // no limit on the rows read, so that the total is true. Timings are in the pull request for #66.
    const candidates = await db
      .select({ ...summaryColumns, description: events.description })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(where)
      .orderBy(asc(events.startsAt), asc(events.id));
    const matches = matchKeywords(candidates, q.keywords);
    return {
      events: matches.slice(0, limit).map(({ description: _, ...summary }) => toIsoDates(summary)),
      total: matches.length,
    };
  }

  const rows = await db
    .select(summaryColumns)
    .from(events)
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(where)
    // The id settles ties, so the cut-off is the same every time.
    .orderBy(asc(events.startsAt), asc(events.id))
    .limit(limit);

  // Only a full page can be hiding more, so most searches need no second query.
  const total = rows.length < limit ? rows.length : await db.$count(events, where);
  return { events: rows.map(toIsoDates), total };
}

/** One event by id, whatever its date or status. Null when there is no such event. */
export async function findEventById(db: Database, id: string): Promise<EventDetails | null> {
  const [row] = await db
    .select({ ...mapEventColumns, status: events.status })
    .from(events)
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(eq(events.id, id));
  return row ? toIsoDates(row) : null;
}

/** Start-hour condition for the given windows, or null when they don't narrow anything. */
function timeOfDayFilter(windows: EventSearch["timeOfDay"], timeZone: string | undefined) {
  if (!windows?.length) return null;
  const hours = hoursForTimeOfDay(windows);
  // Fewer than 24 hours selected means the filter actually narrows the results.
  if (hours.length === 24) return null;
  const tz = timeZone ?? DEFAULT_TIME_ZONE;
  return sql`extract(hour from ${events.startsAt} at time zone ${tz}) in (${sql.join(
    hours.map((h) => sql`${h}`),
    sql`, `,
  )})`;
}

const summaryColumns = {
  id: events.id,
  title: events.title,
  categoryId: events.categoryId,
  startsAt: events.startsAt,
  endsAt: events.endsAt,
  lat: sql<number>`ST_Y(${events.location})`,
  lng: sql<number>`ST_X(${events.location})`,
  venueName: venues.name,
  priceMin: events.priceMin,
  priceMax: events.priceMax,
};

const mapEventColumns = {
  ...summaryColumns,
  description: events.description,
  venueAddress: venues.address,
  url: events.url,
  imageUrl: events.imageUrl,
  currency: events.currency,
};

function toIsoDates<T extends { startsAt: Date; endsAt: Date | null }>(r: T) {
  return { ...r, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt?.toISOString() ?? null };
}

// ---------------------------------------------------------------------------
// Interests, RSVPs and "For you"
// ---------------------------------------------------------------------------

/** Categories the user picked plus their RSVP counts per category. */
export async function getInterestSignals(db: Database, userId: string): Promise<InterestSignals> {
  const [picked, history] = await Promise.all([
    db
      .select({ categoryId: userCategoryPrefs.categoryId })
      .from(userCategoryPrefs)
      .where(eq(userCategoryPrefs.userId, userId)),
    db
      .select({
        categoryId: events.categoryId,
        going: sql<number>`count(*) filter (where ${rsvps.status} = 'going')::int`,
        interested: sql<number>`count(*) filter (where ${rsvps.status} = 'interested')::int`,
      })
      .from(rsvps)
      .innerJoin(events, eq(events.id, rsvps.eventId))
      .where(eq(rsvps.userId, userId))
      .groupBy(events.categoryId),
  ]);
  return { picked: picked.map((p) => p.categoryId), rsvps: history };
}

/** Replaces the user's picked categories. Unknown ids are ignored. */
export async function setPickedCategories(db: Database, userId: string, categoryIds: readonly string[]) {
  const ids = [...new Set(categoryIds.filter(isCategoryId))];
  await db.transaction(async (tx) => {
    await tx.delete(userCategoryPrefs).where(eq(userCategoryPrefs.userId, userId));
    if (ids.length) await tx.insert(userCategoryPrefs).values(ids.map((categoryId) => ({ userId, categoryId })));
  });
  return ids;
}

export async function getRsvp(db: Database, userId: string, eventId: string): Promise<RsvpStatus | null> {
  const [row] = await db
    .select({ status: rsvps.status })
    .from(rsvps)
    .where(and(eq(rsvps.userId, userId), eq(rsvps.eventId, eventId)));
  return row?.status ?? null;
}

/**
 * Sets or clears the user's RSVP. An invite that already brought them stays
 * attached, so the inviter's "people brought" count survives a status change.
 */
export async function setRsvp(db: Database, userId: string, eventId: string, status: RsvpStatus | null) {
  if (status === null) {
    await db.delete(rsvps).where(and(eq(rsvps.userId, userId), eq(rsvps.eventId, eventId)));
    return;
  }
  await db
    .insert(rsvps)
    .values({ userId, eventId, status })
    .onConflictDoUpdate({ target: [rsvps.userId, rsvps.eventId], set: { status } });
}

export type RecommendSearch = {
  userId: string;
  near: { lng: number; lat: number; radiusKm: number };
  /** Defaults to now. */
  from?: Date;
  /** Defaults to `RECOMMEND_DEFAULT_DAYS` after `from`. */
  to?: Date;
  /** Narrows the picks to these categories (still only ones the user has an interest in). */
  categoryIds?: string[];
  timeOfDay?: EventSearch["timeOfDay"];
  timeZone?: string;
  limit?: number;
};

/** How far ahead "For you" looks when no end date is given. */
export const RECOMMEND_DEFAULT_DAYS = 30;

export type Recommendations = {
  /** False when the user has picked nothing and RSVPed to nothing, so there is nothing to rank on. */
  hasInterests: boolean;
  /** False when a category filter is set but none of its categories are among the user's interests. */
  filterMatchesInterests: boolean;
  events: RecommendedEvent[];
};

/**
 * Upcoming events near a point in categories the user cares about, ranked by
 * interest, distance and date. Events the user already RSVPed to are left out.
 */
export async function recommendEvents(db: Database, q: RecommendSearch): Promise<Recommendations> {
  const signals = await getInterestSignals(db, q.userId);
  let categoryIds = [...categoryAffinity(signals).keys()];
  if (!categoryIds.length) return { hasInterests: false, filterMatchesInterests: true, events: [] };
  if (q.categoryIds?.length) {
    const wanted = new Set(q.categoryIds);
    categoryIds = categoryIds.filter((c) => wanted.has(c));
    if (!categoryIds.length) return { hasInterests: true, filterMatchesInterests: false, events: [] };
  }

  const from = q.from ?? new Date();
  const to = q.to ?? new Date(from.getTime() + RECOMMEND_DEFAULT_DAYS * 86_400_000);
  const here = sql`ST_SetSRID(ST_MakePoint(${q.near.lng}, ${q.near.lat}), 4326)::geography`;
  const rows = await db
    .select({ ...mapEventColumns, distanceKm: sql<number>`ST_Distance(${events.location}::geography, ${here}) / 1000` })
    .from(events)
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(
      and(
        eq(events.status, "scheduled"),
        inArray(events.categoryId, categoryIds),
        sql`coalesce(${events.endsAt}, ${events.startsAt}) >= ${from.toISOString()}::timestamptz`,
        lte(events.startsAt, to),
        timeOfDayFilter(q.timeOfDay, q.timeZone) ?? undefined,
        sql`ST_DWithin(${events.location}::geography, ${here}, ${q.near.radiusKm * 1000})`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(rsvps)
            .where(and(eq(rsvps.eventId, events.id), eq(rsvps.userId, q.userId))),
        ),
      ),
    )
    .orderBy(asc(events.startsAt), asc(events.id))
    // Rank every candidate: a lower limit would drop the latest ones however well they fit.
    .limit(MAX_SEARCH_EVENTS);

  const candidates: Candidate[] = rows.map((r) => ({ ...toIsoDates(r), distanceKm: Number(r.distanceKm) }));
  return {
    hasInterests: true,
    filterMatchesInterests: true,
    events: rankRecommendations(candidates, signals, { now: from, limit: Math.min(q.limit ?? 20, 50) }),
  };
}
