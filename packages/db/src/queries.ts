import { and, asc, eq, gt, inArray, isNotNull, lte, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { artistKey, MAX_ARTISTS_PER_USER } from "./artists";
import { isCategoryId } from "./categories";
import type { Database } from "./client";
import { matchKeywords } from "./keywords";
import { categoryAffinity, hasInterests, rankRecommendations, type Candidate, type InterestSignals } from "./recommend";
import { eventArtists, events, rsvps, userArtists, userCategoryPrefs, venues } from "./schema";
import {
  DEFAULT_TIME_ZONE,
  hoursForTimeOfDay,
  MAX_SEARCH_EVENTS,
  type EventDetails,
  type EventSearch,
  type EventSearchResult,
  type EventSummary,
  type MapEvent,
  type RecommendedEvent,
  type RsvpEvent,
  type RsvpStatus,
  type UpcomingArtist,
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
  return row ? { ...toIsoDates(row), otherDates: await findOtherDates(db, id) } : null;
}

/** Sources list each performance as its own event, so the same title at the same venue is the same show. */
async function findOtherDates(db: Database, id: string, limit = 6): Promise<EventSummary[]> {
  const shown = alias(events, "shown");
  const rows = await db
    .select(summaryColumns)
    .from(shown)
    .innerJoin(
      events,
      and(eq(events.venueId, shown.venueId), sql`lower(${events.title}) = lower(${shown.title})`, ne(events.id, shown.id)),
    )
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(and(eq(shown.id, id), eq(events.status, "scheduled"), gt(events.startsAt, sql`now()`)))
    .orderBy(asc(events.startsAt), asc(events.id))
    .limit(limit);
  return rows.map(toIsoDates);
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

/** Categories and artists the user picked plus their RSVP counts per category. */
export async function getInterestSignals(db: Database, userId: string): Promise<InterestSignals> {
  const [picked, history, artists] = await Promise.all([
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
    db
      .select({ name: userArtists.name })
      .from(userArtists)
      .where(eq(userArtists.userId, userId))
      .orderBy(asc(userArtists.createdAt), asc(userArtists.artistKey)),
  ]);
  return { picked: picked.map((p) => p.categoryId), rsvps: history, artists: artists.map((a) => a.name) };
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

/** Adds an artist the user likes. Does nothing when it is there already, or when the list is full. */
export async function addUserArtist(db: Database, userId: string, name: string): Promise<"added" | "full"> {
  const count = await db.$count(userArtists, eq(userArtists.userId, userId));
  if (count >= MAX_ARTISTS_PER_USER) return "full";
  await db.insert(userArtists).values({ userId, artistKey: artistKey(name), name }).onConflictDoNothing();
  return "added";
}

export async function removeUserArtist(db: Database, userId: string, name: string) {
  await db.delete(userArtists).where(and(eq(userArtists.userId, userId), eq(userArtists.artistKey, artistKey(name))));
}

/** Artists with an upcoming event who have a word starting with `text` in their name; names that start with it come first. */
export async function findUpcomingArtists(db: Database, text: string, limit = 6): Promise<UpcomingArtist[]> {
  const key = artistKey(text);
  if (!key) return [];
  // Not LIKE, so that typed "%" and "_" need no escaping.
  const starts = sql`starts_with(${eventArtists.artistKey}, ${key})`;
  const matches = or(starts, sql`strpos(lower(${eventArtists.name}), ${` ${text.trim().toLowerCase()}`}) > 0`);
  const next = sql<Date>`min(${events.startsAt})`.mapWith(events.startsAt);
  const rows = await db
    .select({ name: sql<string>`min(${eventArtists.name})`, nextStartsAt: next })
    .from(eventArtists)
    .innerJoin(events, eq(events.id, eventArtists.eventId))
    .where(and(eq(events.status, "scheduled"), sql`coalesce(${events.endsAt}, ${events.startsAt}) >= now()`, matches))
    .groupBy(eventArtists.artistKey)
    .orderBy(sql`${starts} desc`, asc(next), asc(eventArtists.artistKey))
    .limit(limit);
  return rows.map((r) => ({ name: r.name, nextStartsAt: r.nextStartsAt.toISOString() }));
}

export async function getRsvp(db: Database, userId: string, eventId: string): Promise<RsvpStatus | null> {
  const [row] = await db
    .select({ status: rsvps.status })
    .from(rsvps)
    .where(and(eq(rsvps.userId, userId), eq(rsvps.eventId, eventId)));
  return row?.status ?? null;
}

/**
 * Events the user answered that ended less than a day ago or are still to come, soonest first, whatever
 * their status. Many events have no end time, so the caller decides which of today's are over.
 */
export async function findRsvpEvents(db: Database, userId: string, now = new Date()): Promise<RsvpEvent[]> {
  const since = new Date(now.getTime() - 86_400_000);
  const rows = await db
    .select({ ...summaryColumns, venueAddress: venues.address, status: events.status, rsvp: rsvps.status })
    .from(rsvps)
    .innerJoin(events, eq(events.id, rsvps.eventId))
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(and(eq(rsvps.userId, userId), sql`coalesce(${events.endsAt}, ${events.startsAt}) >= ${since.toISOString()}::timestamptz`))
    .orderBy(asc(events.startsAt), asc(events.id));
  return rows.map(toIsoDates);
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
  /** Defaults to `RECOMMEND_DEFAULT_DAYS` after `from`, and to no limit for artists the user likes. */
  to?: Date;
  /** Narrows the picks to these categories (still only ones the user has an interest in, or with an artist they like). */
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
  /** False when a category filter is set, none of its categories are among the user's interests, and no artist they like plays in them. */
  filterMatchesInterests: boolean;
  events: RecommendedEvent[];
};

/**
 * Upcoming events near a point in categories the user cares about or by artists
 * they like, ranked by interest, distance and date. Events the user already RSVPed to are left out.
 */
export async function recommendEvents(db: Database, q: RecommendSearch): Promise<Recommendations> {
  const signals = await getInterestSignals(db, q.userId);
  let categoryIds = [...categoryAffinity(signals).keys()];
  const artists = new Map(signals.artists.map((name) => [artistKey(name), name]));
  if (!hasInterests(signals)) return { hasInterests: false, filterMatchesInterests: true, events: [] };
  if (q.categoryIds?.length) {
    const wanted = new Set(q.categoryIds);
    categoryIds = categoryIds.filter((c) => wanted.has(c));
    if (!categoryIds.length && !artists.size) return { hasInterests: true, filterMatchesInterests: false, events: [] };
  }

  const from = q.from ?? new Date();
  const to = q.to ?? new Date(from.getTime() + RECOMMEND_DEFAULT_DAYS * 86_400_000);
  const here = sql`ST_SetSRID(ST_MakePoint(${q.near.lng}, ${q.near.lat}), 4326)::geography`;
  // Each event once, with the user's artists who play at it.
  const liked = db
    .select({ eventId: eventArtists.eventId, keys: sql<string[]>`array_agg(distinct ${eventArtists.artistKey})`.as("keys") })
    .from(eventArtists)
    .where(inArray(eventArtists.artistKey, [...artists.keys()]))
    .groupBy(eventArtists.eventId)
    .as("liked");
  const rows = await db
    .select({
      ...mapEventColumns,
      distanceKm: sql<number>`ST_Distance(${events.location}::geography, ${here}) / 1000`,
      likedKeys: liked.keys,
    })
    .from(events)
    .leftJoin(venues, eq(events.venueId, venues.id))
    .leftJoin(liked, eq(liked.eventId, events.id))
    .where(
      and(
        eq(events.status, "scheduled"),
        or(
          and(inArray(events.categoryId, categoryIds), lte(events.startsAt, to)),
          // A tour date is worth knowing about months ahead, so only a date the user chose limits these.
          and(isNotNull(liked.eventId), q.to && lte(events.startsAt, q.to)),
        ),
        q.categoryIds?.length ? inArray(events.categoryId, q.categoryIds) : undefined,
        sql`coalesce(${events.endsAt}, ${events.startsAt}) >= ${from.toISOString()}::timestamptz`,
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

  const candidates: Candidate[] = rows.map(({ likedKeys, ...r }) => ({
    ...toIsoDates(r),
    distanceKm: Number(r.distanceKm),
    likedArtists: (likedKeys ?? []).map((k) => artists.get(k)!),
  }));
  return {
    hasInterests: true,
    filterMatchesInterests: categoryIds.length > 0 || candidates.length > 0,
    events: rankRecommendations(candidates, signals, { now: from, limit: Math.min(q.limit ?? 20, 50) }),
  };
}
