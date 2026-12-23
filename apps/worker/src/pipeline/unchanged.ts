import { and, artistKey, type Database, eq, inArray, schema, sql } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { isDeepStrictEqual } from "node:util";
import { hasUnknownTime } from "../lib/time";
import { artistsOf } from "./artists";
import { type Candidate, pickMatch } from "./match";
import { byPriority, eventFields, type ResolvedVenue, sameTimeAndPlace, sourceLink } from "./store";

const { eventArtists, events, eventSources, venues } = schema;

type Placed = { e: NormalizedEvent & { categoryId: CategoryId }; venue: ResolvedVenue };

/**
 * Mark the listings that are stored exactly as this source gives them as seen, and return their ids.
 * `upsertEvent` would change nothing else for them, but needs many round trips per event, which took
 * most of an import. Anything in doubt is left out and goes through `upsertEvent`: a changed field, an
 * event hidden as unlisted, or a stored event that might be the same one.
 */
export async function refreshUnchanged(db: Database, sourceId: string, listings: Placed[]): Promise<Set<string>> {
  const count = new Map<string, number>();
  for (const { e } of listings) count.set(e.externalId, (count.get(e.externalId) ?? 0) + 1);

  const rows = await db
    .select({
      event: events,
      lat: sql<number>`ST_Y(${events.location})`,
      lng: sql<number>`ST_X(${events.location})`,
      externalId: eventSources.externalId,
      sourceUrl: eventSources.sourceUrl,
      raw: eventSources.raw,
    })
    .from(eventSources)
    .innerJoin(events, eq(events.id, eventSources.eventId))
    .where(and(eq(eventSources.sourceId, sourceId), inArray(eventSources.externalId, [...count.keys()])));
  if (!rows.length) return new Set();

  const ids = [...new Set(rows.map((r) => r.event.id))];
  const links = await db
    .select({ eventId: eventSources.eventId, sourceId: eventSources.sourceId, firstSeenAt: eventSources.firstSeenAt })
    .from(eventSources)
    .where(inArray(eventSources.eventId, ids));
  const linksOf = byEvent(links);
  const artists = await db
    .select({ eventId: eventArtists.eventId, key: eventArtists.artistKey, name: eventArtists.name })
    .from(eventArtists)
    .where(and(eq(eventArtists.sourceId, sourceId), inArray(eventArtists.eventId, ids)));
  const artistsOfEvent = byEvent(artists);

  const stored = new Map(rows.map((r) => [r.externalId, r]));
  const same = listings.filter(({ e, venue }) => {
    const row = stored.get(e.externalId);
    // Two listings with one id, or two ids on one event, overwrite each other in turn.
    if (!row || count.get(e.externalId)! > 1) return false;
    const eventLinks = linksOf.get(row.event.id)!;
    if (eventLinks.filter((l) => l.sourceId === sourceId).length > 1) return false;
    const link = sourceLink(e);
    if (link.sourceUrl !== row.sourceUrl || !isDeepStrictEqual(asJson(link.raw), row.raw)) return false;
    const names = artistsOf(e).map((name) => `${artistKey(name)}|${name}`);
    if (!isDeepStrictEqual(names.sort(), (artistsOfEvent.get(row.event.id) ?? []).map((a) => `${a.key}|${a.name}`).sort())) return false;
    const owner = eventLinks.sort(byPriority)[0]?.sourceId === sourceId;
    return owner ? ownsSame(e, venue, row) : addsNothing(e, venue, row.event);
  });
  if (!same.length) return new Set();

  const matched = await withMatch(db, same.map((s) => ({ ...s, id: stored.get(s.e.externalId)!.event.id })));
  const unchanged = same.map(({ e }) => e.externalId).filter((id) => !matched.has(id));
  if (unchanged.length) {
    await db
      .update(eventSources)
      .set({ lastSeenAt: new Date() })
      .where(and(eq(eventSources.sourceId, sourceId), inArray(eventSources.externalId, unchanged)));
  }
  return new Set(unchanged);
}

function byEvent<T extends { eventId: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(r.eventId, [...(out.get(r.eventId) ?? []), r]);
  return out;
}

const asJson = (value: unknown) => (value == null ? null : JSON.parse(JSON.stringify(value)));

type Row = { event: typeof events.$inferSelect; lat: number; lng: number };

/** The owner writes every field, so every field has to be there already. */
function ownsSame(e: Placed["e"], venue: ResolvedVenue, { event, lat, lng }: Row): boolean {
  const { location: _, ...fields } = eventFields(e, venue);
  if (Math.abs(lat - venue.lat) > 1e-9 || Math.abs(lng - venue.lng) > 1e-9) return false;
  return Object.entries(fields).every(([key, value]) => sameValue(value, event[key as keyof typeof fields]));
}

/** Other sources only fill gaps, bring back a hidden event, or give the time where only the date was known. */
function addsNothing(e: Placed["e"], venue: ResolvedVenue, event: Row["event"]): boolean {
  const fields = eventFields(e, venue);
  if (event.status === "unlisted" || hasUnknownTime(event.startsAt)) return false;
  return (["description", "endsAt", "url", "imageUrl", "priceMin", "priceMax", "currency"] as const).every(
    (key) => fields[key] === null || event[key] !== null,
  );
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  // Prices come back with two decimals.
  return a === b || (a != null && b != null && /^\d+(\.\d+)?$/.test(String(a)) && Number(a) === Number(b));
}

/** Ids of the listings that look like another stored event too, by the same rules as `upsertEvent`. */
async function withMatch(db: Database, listings: (Placed & { id: string })[]): Promise<Set<string>> {
  const input = listings.map(({ e, venue, id }) => ({ id, at: e.startsAt.toISOString(), lng: venue.lng, lat: venue.lat }));
  const rows = await db.execute<{ for_id: string; id: string; title: string; starts_at: string; venue_name: string | null; meters: number }>(sql`
    select q.id as for_id, e.id, e.title, e.starts_at, v.name as venue_name, ST_Distance(e.location::geography, q.here) as meters
    from (
      select id, at, ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography as here
      from jsonb_to_recordset(${JSON.stringify(input)}::text::jsonb) as j(id uuid, at timestamptz, lng float8, lat float8)
    ) q
    join ${events} e on true
    left join ${venues} v on v.id = e.venue_id
    where ${sameTimeAndPlace(sql`q.at`, sql`q.here`)}
      and e.id <> q.id
      and not exists (
        select 1 from ${eventSources} s
        where s.event_id = e.id and s.source_id in (select c.source_id from ${eventSources} c where c.event_id = q.id)
      )`);
  const candidates = new Map<string, Candidate[]>();
  for (const r of rows) {
    const candidate = { id: r.id, title: r.title, startsAt: new Date(r.starts_at), venueName: r.venue_name, meters: r.meters };
    candidates.set(r.for_id, [...(candidates.get(r.for_id) ?? []), candidate]);
  }
  return new Set(
    listings
      .filter(({ e, id }) => pickMatch({ title: e.title, startsAt: e.startsAt, venueName: e.venue.name }, candidates.get(id) ?? []))
      .map(({ e }) => e.externalId),
  );
}
