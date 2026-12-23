import { and, artistKey, type Database, eq, inArray, schema, type SQL, sql, toPoint } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { sameStreetAddress } from "../lib/address";
import { normalizeTitle } from "../lib/text";
import { DEFAULT_TZ, hasUnknownTime } from "../lib/time";
import { artistsOf } from "./artists";
import { distanceKm, type Geocoder, GeocodingUnavailable, inServiceArea } from "./geocode";
import { MATCH_MINUTES, NEARBY_METERS, pickMatch, SAME_PLACE_METERS } from "./match";

const { eventArtists, events, eventSources, invites, rsvps, venues } = schema;

/**
 * When two sources describe the same event, the lower number owns the shared
 * fields; others only fill gaps. Unlisted sources rank last.
 */
export const SOURCE_PRIORITY: Record<string, number> = {
  ticketmaster: 1,
  "jsonld-venues": 2,
  "etix-venues": 2,
  "axs-venues": 2,
  "city-winery": 2,
  "penn-museum": 2,
  "colonial-theatre": 2,
  "phila-gov-calendars": 3,
  "free-library": 3,
  seed: 9,
};
const priority = (id: string) => SOURCE_PRIORITY[id] ?? 5;

/** Don't retry a failed geocode for this long. */
const GEOCODE_RETRY_MS = 30 * 86_400_000;

export type ResolvedVenue = { id: string; lat: number; lng: number };

export type VenueResolver = (v: NormalizedEvent["venue"]) => Promise<ResolvedVenue | null>;

/**
 * Find or create the venue row and make sure it has coordinates. The venues table
 * doubles as the geocode cache, so each place is geocoded once.
 */
export function createVenueResolver(db: Database, geocode: Geocoder | undefined, log: (m: string) => void): VenueResolver {
  const cache = new Map<string, Promise<ResolvedVenue | null>>();
  return (v) => {
    const key = `${v.name.trim().toLowerCase()}|${(v.address ?? "").trim().toLowerCase()}|${v.lat?.toFixed(4) ?? ""}`;
    let hit = cache.get(key);
    if (!hit) {
      hit = resolve(v);
      cache.set(key, hit);
    }
    return hit;
  };

  async function resolve(v: NormalizedEvent["venue"]): Promise<ResolvedVenue | null> {
    const name = v.name.trim();
    const address = v.address?.trim() || null;
    const given = v.lat != null && v.lng != null && inServiceArea(v.lat, v.lng) ? { lat: v.lat, lng: v.lng } : null;

    const candidates = await db
      .select({
        id: venues.id,
        address: venues.address,
        geocodedAt: venues.geocodedAt,
        lat: sql<number | null>`ST_Y(${venues.location})`,
        lng: sql<number | null>`ST_X(${venues.location})`,
      })
      .from(venues)
      .where(sql`lower(${venues.name}) = lower(${name})`);

    const sameAddress = (a: string | null) => !address || !a || a.toLowerCase() === address.toLowerCase() || sameStreetAddress(a, address);
    let row =
      candidates.find((c) => address && c.address?.toLowerCase() === address.toLowerCase()) ??
      candidates.find((c) => sameAddress(c.address) && c.lat != null) ??
      candidates.find((c) => sameAddress(c.address));

    if (!row) {
      const [inserted] = await db
        .insert(venues)
        .values({ name, address, city: v.city, region: v.region, postalCode: v.postalCode })
        .onConflictDoUpdate({ target: [venues.name, venues.address], set: { updatedAt: new Date() } })
        .returning({ id: venues.id, address: venues.address, geocodedAt: venues.geocodedAt });
      row = { ...inserted!, lat: null, lng: null };
    }
    if (row.lat != null && row.lng != null) return { id: row.id, lat: row.lat, lng: row.lng };

    let point = given;
    if (!point && geocode && (!row.geocodedAt || Date.now() - row.geocodedAt.getTime() > GEOCODE_RETRY_MS)) {
      const query = [name, address, v.city ?? "Philadelphia", v.region ?? "PA", v.postalCode].filter(Boolean).join(", ");
      try {
        point = await geocode(query);
        if (!point) log(`geocode: no match in service area for "${query}"`);
      } catch (err) {
        // Not marked as tried, so the next run tries again. The run reports a used-up limit once.
        if (!(err instanceof GeocodingUnavailable)) log(`geocode failed for "${query}": ${(err as Error).message}`);
        return null;
      }
      await db.update(venues).set({ geocodedAt: new Date() }).where(eq(venues.id, row.id));
    }
    if (!point) return null;
    await db
      .update(venues)
      .set({ location: toPoint(point.lng, point.lat) as never, geocodedAt: new Date() })
      .where(eq(venues.id, row.id));
    return { id: row.id, ...point };
  }
}

export type UpsertResult = "inserted" | "updated" | "merged";

/** Key that makes an exact repeat (same place, minute and title) collide on insert. */
export function dedupeKey(e: Pick<NormalizedEvent, "title" | "startsAt">, venue: Pick<ResolvedVenue, "lat" | "lng">): string {
  const minute = e.startsAt.toISOString().slice(0, 16);
  return `${venue.lat.toFixed(3)},${venue.lng.toFixed(3)}|${minute}|${normalizeTitle(e.title)}`;
}

/** What an event's row holds when this listing owns it. */
export const eventFields = (e: NormalizedEvent & { categoryId: CategoryId }, venue: ResolvedVenue) => ({
  title: e.title,
  description: e.description ?? null,
  categoryId: e.categoryId,
  startsAt: e.startsAt,
  endsAt: e.endsAt ?? null,
  venueId: venue.id,
  location: toPoint(venue.lng, venue.lat) as never,
  url: e.url ?? e.sourceUrl ?? null,
  imageUrl: e.imageUrl ?? null,
  priceMin: e.priceMin != null ? String(e.priceMin) : null,
  priceMax: e.priceMax != null ? String(e.priceMax) : null,
  currency: e.currency ?? (e.priceMin != null ? "USD" : null),
  status: e.status ?? "scheduled",
});

export const sourceLink = (e: NormalizedEvent) => ({
  sourceId: e.sourceId,
  externalId: e.externalId,
  sourceUrl: e.sourceUrl ?? e.url ?? null,
  raw: (e.raw ?? null) as never,
});

/**
 * Insert or update one event and record where it was seen. Order of matching:
 * 1. this source already reported this externalId → same event;
 * 2. a stored event at the same place and time has a similar title (see match.ts) → same event;
 * 3. otherwise a new event.
 *
 * In case 1 the event is also compared with the others, because a corrected title or start time
 * can show that two stored events are one. Those are combined with `mergeEvents`.
 *
 * `liveIds` are all ids this source reported in this run. They tell a second show at the same
 * venue (both ids still listed) from one show whose id changed (the old id is gone).
 */
export async function upsertEvent(
  db: Database,
  e: NormalizedEvent & { categoryId: CategoryId },
  venue: ResolvedVenue,
  liveIds?: ReadonlySet<string>,
): Promise<UpsertResult> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Database;
    const fields = eventFields(e, venue);
    const link = sourceLink(e);

    const [existing] = await tx
      .select({ eventId: eventSources.eventId })
      .from(eventSources)
      .where(and(eq(eventSources.sourceId, e.sourceId), eq(eventSources.externalId, e.externalId)));

    let eventId = existing?.eventId;
    let result: UpsertResult = "updated";
    const match = await findMatch(tx, e, venue, { currentId: eventId, liveIds });
    if (match) {
      eventId = eventId ? await mergeEvents(tx, eventId, match) : match;
      result = "merged";
    }
    if (!eventId) {
      const key = dedupeKey(e, venue);
      const insert = (dedupeKey: string) =>
        tx.insert(events).values({ ...fields, dedupeKey }).onConflictDoNothing({ target: events.dedupeKey }).returning({ id: events.id });
      let [row] = await insert(key);
      if (!row) {
        const [dup] = await tx.select({ id: events.id, startsAt: events.startsAt }).from(events).where(eq(events.dedupeKey, key));
        // A rescheduled event keeps the key of its first date, which another showing may now have.
        if (dup!.startsAt.getTime() === e.startsAt.getTime()) {
          eventId = dup!.id;
          result = "merged";
        } else [row] = await insert(`${key}|${e.sourceId}:${e.externalId}`);
      }
      if (row) {
        await tx.insert(eventSources).values({ eventId: row.id, ...link });
        await saveArtists(tx, row.id, e);
        return "inserted";
      }
    }
    if (!eventId) throw new Error(`could not store "${e.title}" (${e.sourceId} ${e.externalId})`);

    await tx
      .insert(eventSources)
      .values({ eventId, ...link })
      .onConflictDoUpdate({
        target: [eventSources.sourceId, eventSources.externalId],
        set: { eventId, sourceUrl: link.sourceUrl, raw: link.raw, lastSeenAt: new Date() },
      });

    await saveArtists(tx, eventId, e);
    if (await ownsEvent(tx, eventId, e.sourceId)) {
      const startsAt = hasUnknownTime(e.startsAt) ? knownStart(sql`${events.startsAt}`, sql`${e.startsAt.toISOString()}::timestamptz`) : e.startsAt;
      await tx.update(events).set({ ...fields, startsAt }).where(eq(events.id, eventId));
    } else {
      // Lower-priority source: only fill what the owner left empty.
      await tx
        .update(events)
        .set({
          // Listed again, by a source that doesn't own it.
          status: sql`case when ${events.status} = 'unlisted' then ${fields.status}::event_status else ${events.status} end`,
          startsAt: knownStart(sql`${e.startsAt.toISOString()}::timestamptz`, sql`${events.startsAt}`),
          description: sql`coalesce(${events.description}, ${fields.description})`,
          endsAt: sql`coalesce(${events.endsAt}, ${fields.endsAt?.toISOString() ?? null}::timestamptz)`,
          url: sql`coalesce(${events.url}, ${fields.url})`,
          imageUrl: sql`coalesce(${events.imageUrl}, ${fields.imageUrl})`,
          priceMin: sql`coalesce(${events.priceMin}, ${fields.priceMin}::numeric)`,
          priceMax: sql`coalesce(${events.priceMax}, ${fields.priceMax}::numeric)`,
          currency: sql`coalesce(${events.currency}, ${fields.currency})`,
        })
        .where(eq(events.id, eventId));
    }
    return result;
  });
}

/** Replaces the artists this source gives for the event; other sources' stay. */
async function saveArtists(db: Database, eventId: string, e: NormalizedEvent & { categoryId: CategoryId }) {
  await db.delete(eventArtists).where(and(eq(eventArtists.eventId, eventId), eq(eventArtists.sourceId, e.sourceId)));
  const names = artistsOf(e);
  if (names.length) {
    await db.insert(eventArtists).values(names.map((name) => ({ eventId, sourceId: e.sourceId, artistKey: artistKey(name), name })));
  }
}

const localDay = (at: SQL) => sql`(${at} at time zone ${DEFAULT_TZ}::text)::date`;
const isMidnight = (at: SQL) => sql`(${at} at time zone ${DEFAULT_TZ}::text)::time = '00:00'`;
/** `preferred`, unless it only knows the date and `other` has a time on that date (or the other way round). */
const knownStart = (other: SQL, preferred: SQL) =>
  sql`case when ${isMidnight(preferred)} and ${localDay(other)} = ${localDay(preferred)} then ${other} else ${preferred} end`;

/** Stored events `e` (with venue `v`) close enough to be the same event, before titles are compared by `pickMatch`. */
export function sameTimeAndPlace(at: SQL, here: SQL): SQL {
  const minutes = sql`make_interval(mins => ${MATCH_MINUTES}::int)`;
  return sql`e.starts_at between ${at} - interval '25 hours' and ${at} + interval '25 hours'
      and (
        e.starts_at between ${at} - ${minutes} and ${at} + ${minutes}
        or (${localDay(sql`e.starts_at`)} = ${localDay(at)} and (${isMidnight(sql`e.starts_at`)} or ${isMidnight(at)}))
      )
      and ST_DWithin(e.location::geography, ${here}, ${NEARBY_METERS})
      and (ST_DWithin(e.location::geography, ${here}, ${SAME_PLACE_METERS}) or v.name is not null)`;
}

async function findMatch(
  db: Database,
  e: NormalizedEvent,
  venue: ResolvedVenue,
  { currentId, liveIds }: { currentId?: string; liveIds?: ReadonlySet<string> },
): Promise<string | undefined> {
  const at = sql`${e.startsAt.toISOString()}::timestamptz`;
  const here = sql`ST_SetSRID(ST_MakePoint(${venue.lng}, ${venue.lat}), 4326)::geography`;
  // Two stored events that share a source are two listings there, so never combine those. For an event
  // not stored yet, this source's own old ids are the exception: a changed id must find its event.
  const taken = currentId
    ? sql`s.source_id in (select c.source_id from ${eventSources} c where c.event_id = ${currentId})`
    : liveIds
      ? sql`s.source_id = ${e.sourceId} and s.external_id = any(${sql.param([...liveIds])}::text[])`
      : sql`s.source_id = ${e.sourceId}`;
  const rows = await db.execute<{ id: string; title: string; starts_at: string; venue_name: string | null; meters: number }>(sql`
    select e.id, e.title, e.starts_at, v.name as venue_name, ST_Distance(e.location::geography, ${here}) as meters
    from ${events} e
    left join ${venues} v on v.id = e.venue_id
    where ${sameTimeAndPlace(at, here)}
      and e.id is distinct from ${currentId ?? null}::uuid
      and not exists (select 1 from ${eventSources} s where s.event_id = e.id and ${taken})`);
  return pickMatch(
    { title: e.title, startsAt: e.startsAt, venueName: e.venue.name },
    rows.map((r) => ({ id: r.id, title: r.title, startsAt: new Date(r.starts_at), venueName: r.venue_name, meters: r.meters })),
  );
}

/**
 * Combine two stored events that turned out to be the same one, and return the id that stays.
 * The one people have used (RSVPs, invites) stays, so shared links keep working; otherwise the older.
 * RSVPs, invites and source links move over before the other is deleted.
 */
export async function mergeEvents(db: Database, a: string, b: string): Promise<string> {
  const rows = await db.execute<{ id: string }>(sql`
    select e.id from ${events} e
    where e.id in (${a}, ${b})
    order by (select count(*) from ${rsvps} r where r.event_id = e.id) + (select count(*) from ${invites} i where i.event_id = e.id) desc,
      e.created_at, e.id
    for update of e`);
  const keep = rows[0]!.id;
  const drop = rows[1]!.id;

  const links = await db
    .select({ eventId: eventSources.eventId, sourceId: eventSources.sourceId, firstSeenAt: eventSources.firstSeenAt })
    .from(eventSources)
    .where(inArray(eventSources.eventId, [keep, drop]));
  const owner = links.sort(byPriority)[0]?.eventId ?? keep;
  const other = owner === keep ? drop : keep;
  await db.execute(sql`
    update ${events} k set
      title = o.title, category_id = o.category_id, venue_id = o.venue_id, location = o.location, status = o.status,
      starts_at = ${knownStart(sql`x.starts_at`, sql`o.starts_at`)},
      description = coalesce(o.description, x.description),
      ends_at = coalesce(o.ends_at, x.ends_at),
      url = coalesce(o.url, x.url),
      image_url = coalesce(o.image_url, x.image_url),
      price_min = coalesce(o.price_min, x.price_min),
      price_max = coalesce(o.price_max, x.price_max),
      currency = coalesce(o.currency, x.currency),
      updated_at = now()
    from ${events} o, ${events} x
    where k.id = ${keep} and o.id = ${owner} and x.id = ${other}`);

  // Someone may have answered on both: "going" wins over "interested", and an invite stays credited.
  await db.execute(sql`
    insert into ${rsvps} as r (user_id, event_id, status, invite_id, created_at, updated_at)
    select user_id, ${keep}::uuid, status, invite_id, created_at, updated_at from ${rsvps} where event_id = ${drop}
    on conflict (user_id, event_id) do update set
      status = case when 'going' in (r.status, excluded.status) then 'going'::rsvp_status else r.status end,
      invite_id = coalesce(r.invite_id, excluded.invite_id)`);
  await db.update(invites).set({ eventId: keep }).where(eq(invites.eventId, drop));
  await db.update(eventSources).set({ eventId: keep }).where(eq(eventSources.eventId, drop));
  await db.execute(sql`
    insert into ${eventArtists} (event_id, source_id, artist_key, name)
    select ${keep}::uuid, source_id, artist_key, name from ${eventArtists} where event_id = ${drop}
    on conflict do nothing`);
  await db.delete(events).where(eq(events.id, drop));
  return keep;
}

export const byPriority = (a: { sourceId: string; firstSeenAt: Date }, b: { sourceId: string; firstSeenAt: Date }) =>
  priority(a.sourceId) - priority(b.sourceId) || a.firstSeenAt.getTime() - b.firstSeenAt.getTime();

/** The linked source with the best priority (earliest seen on a tie) owns the event's fields. */
async function ownsEvent(db: Database, eventId: string, sourceId: string): Promise<boolean> {
  const links = await db
    .select({ sourceId: eventSources.sourceId, firstSeenAt: eventSources.firstSeenAt })
    .from(eventSources)
    .where(eq(eventSources.eventId, eventId));
  return links.sort(byPriority)[0]?.sourceId === sourceId;
}

/**
 * Geocode every venue that has an address again and move it (and its events) when the
 * result is more than `minMoveMeters` away. For fixing hand-entered coordinates once a
 * geocoding key is available. Returns how many venues moved.
 */
export async function regeocodeVenues(db: Database, geocode: Geocoder, log: (m: string) => void, minMoveMeters = 25): Promise<number> {
  const rows = await db
    .select({
      id: venues.id,
      name: venues.name,
      address: venues.address,
      city: venues.city,
      region: venues.region,
      lat: sql<number | null>`ST_Y(${venues.location})`,
      lng: sql<number | null>`ST_X(${venues.location})`,
    })
    .from(venues)
    .where(sql`${venues.address} is not null`);
  let moved = 0;
  for (const v of rows) {
    const query = [v.name, v.address, v.city ?? "Philadelphia", v.region ?? "PA"].join(", ");
    const point = await geocode(query).catch((err: Error) => (log(`geocode failed for "${query}": ${err.message}`), null));
    if (!point) continue;
    const meters = v.lat != null && v.lng != null ? distanceKm(v.lat, v.lng, point.lat, point.lng) * 1000 : Infinity;
    if (meters < minMoveMeters) continue;
    await db.transaction(async (tx) => {
      await tx.update(venues).set({ location: toPoint(point.lng, point.lat) as never, geocodedAt: new Date() }).where(eq(venues.id, v.id));
      await tx.update(events).set({ location: toPoint(point.lng, point.lat) as never }).where(eq(events.venueId, v.id));
    });
    log(`moved ${v.name} (${v.address}) by ${Number.isFinite(meters) ? Math.round(meters) : "?"} m`);
    moved++;
  }
  return moved;
}
