import { and, type Database, eq, schema, sql, toPoint } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { sameStreetAddress } from "../lib/address";
import { normalizeTitle, titleSimilarity } from "../lib/text";
import { distanceKm, type Geocoder, GeocodingUnavailable, inServiceArea } from "./geocode";

const { events, eventSources, venues } = schema;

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
  "phila-gov-calendars": 3,
  "free-library": 3,
  seed: 9,
};
const priority = (id: string) => SOURCE_PRIORITY[id] ?? 5;

/** Same event if within this distance and start window, and titles overlap enough. */
const MATCH_METERS = 250;
const MATCH_MINUTES = 90;
const MATCH_TITLE = 0.6;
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

/**
 * Insert or update one event and record where it was seen. Order of matching:
 * 1. this source already reported this externalId → same event;
 * 2. another source has an event within 250 m, ±90 min, with a similar title → same event;
 * 3. otherwise a new event.
 */
export async function upsertEvent(
  db: Database,
  e: NormalizedEvent & { categoryId: CategoryId },
  venue: ResolvedVenue,
): Promise<UpsertResult> {
  return db.transaction(async (tx) => {
    const fields = {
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
    };
    const link = {
      sourceId: e.sourceId,
      externalId: e.externalId,
      sourceUrl: e.sourceUrl ?? e.url ?? null,
      raw: (e.raw ?? null) as never,
    };

    const [existing] = await tx
      .select({ eventId: eventSources.eventId })
      .from(eventSources)
      .where(and(eq(eventSources.sourceId, e.sourceId), eq(eventSources.externalId, e.externalId)));

    let eventId = existing?.eventId;
    let result: UpsertResult = "updated";
    if (!eventId) {
      eventId = await findMatch(tx as unknown as Database, e, venue);
      result = "merged";
    }
    if (!eventId) {
      const [row] = await tx
        .insert(events)
        .values({ ...fields, dedupeKey: dedupeKey(e, venue) })
        .onConflictDoNothing({ target: events.dedupeKey })
        .returning({ id: events.id });
      if (row) {
        await tx.insert(eventSources).values({ eventId: row.id, ...link });
        return "inserted";
      }
      const [dup] = await tx.select({ id: events.id }).from(events).where(eq(events.dedupeKey, dedupeKey(e, venue)));
      eventId = dup!.id;
      result = "merged";
    }

    await tx
      .insert(eventSources)
      .values({ eventId, ...link })
      .onConflictDoUpdate({
        target: [eventSources.sourceId, eventSources.externalId],
        set: { eventId, sourceUrl: link.sourceUrl, raw: link.raw, lastSeenAt: new Date() },
      });

    if (await ownsEvent(tx as unknown as Database, eventId, e.sourceId)) {
      await tx.update(events).set(fields).where(eq(events.id, eventId));
    } else {
      // Lower-priority source: only fill what the owner left empty.
      await tx
        .update(events)
        .set({
          // Listed again, by a source that doesn't own it.
          status: sql`case when ${events.status} = 'unlisted' then ${fields.status}::event_status else ${events.status} end`,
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

async function findMatch(db: Database, e: NormalizedEvent, venue: ResolvedVenue): Promise<string | undefined> {
  const from = new Date(e.startsAt.getTime() - MATCH_MINUTES * 60_000).toISOString();
  const to = new Date(e.startsAt.getTime() + MATCH_MINUTES * 60_000).toISOString();
  const rows = await db.execute<{ id: string; title: string; starts_at: string }>(sql`
    select e.id, e.title, e.starts_at
    from ${events} e
    where ST_DWithin(e.location::geography, ST_SetSRID(ST_MakePoint(${venue.lng}, ${venue.lat}), 4326)::geography, ${MATCH_METERS})
      and e.starts_at between ${from}::timestamptz and ${to}::timestamptz
      and not exists (
        select 1 from ${eventSources} s where s.event_id = e.id and s.source_id = ${e.sourceId}
      )
    limit 50`);
  let best: { id: string; score: number } | undefined;
  for (const r of rows) {
    const sim = titleSimilarity(e.title, r.title);
    if (sim < MATCH_TITLE) continue;
    const minutesOff = Math.abs(new Date(r.starts_at).getTime() - e.startsAt.getTime()) / 60_000;
    const score = sim - minutesOff / (MATCH_MINUTES * 10);
    if (!best || score > best.score) best = { id: r.id, score };
  }
  return best?.id;
}

/** The linked source with the best priority (earliest seen on a tie) owns the event's fields. */
async function ownsEvent(db: Database, eventId: string, sourceId: string): Promise<boolean> {
  const links = await db
    .select({ sourceId: eventSources.sourceId, firstSeenAt: eventSources.firstSeenAt })
    .from(eventSources)
    .where(eq(eventSources.eventId, eventId));
  links.sort((a, b) => priority(a.sourceId) - priority(b.sourceId) || a.firstSeenAt.getTime() - b.firstSeenAt.getTime());
  return links[0]?.sourceId === sourceId;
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
