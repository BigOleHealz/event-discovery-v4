import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database, eq, inArray, schema, sql } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { type Geocoder, limitGeocoder } from "../src/pipeline/geocode";
import { createVenueResolver, regeocodeVenues, upsertEvent } from "../src/pipeline/store";

/** Needs the PostGIS database with migrations and seed applied (CI does both). */
describe.skipIf(!process.env.DATABASE_URL)("store (database)", () => {
  let db: Database;
  const tag = `t${Date.now().toString(36)}`;
  const start = new Date(Date.now() + 30 * 86_400_000);
  start.setUTCMinutes(0, 0, 0);
  const touched = new Set<string>();
  const venueNames = [`Testbranch ${tag} Library`, `Nowhere ${tag} Hall`, `Misplaced ${tag} Club`];
  const geocodeCalls: string[] = [];
  const geocode: Geocoder = async (q) => {
    geocodeCalls.push(q);
    return q.startsWith("Nowhere") ? null : { lat: 39.95, lng: -75.17 };
  };
  const log = () => {};

  const ev = (over: Partial<NormalizedEvent> & { sourceId: string; externalId: string; title: string }): NormalizedEvent & { categoryId: CategoryId } => ({
    startsAt: start,
    categoryId: "music",
    venue: { name: "Underground Arts", address: "1200 Callowhill St" },
    ...over,
  });

  async function store(e: NormalizedEvent & { categoryId: CategoryId }, resolve = createVenueResolver(db, geocode, log)) {
    const venue = await resolve(e.venue);
    if (!venue) return { result: "no-venue" as const };
    const result = await upsertEvent(db, e, venue);
    const [link] = await db.select().from(schema.eventSources).where(eq(schema.eventSources.externalId, e.externalId));
    touched.add(link!.eventId);
    const [row] = await db.select().from(schema.events).where(eq(schema.events.id, link!.eventId));
    return { result, event: row! };
  }

  beforeAll(() => {
    db = createDb();
  });

  afterAll(async () => {
    if (touched.size) await db.delete(schema.events).where(inArray(schema.events.id, [...touched]));
    await db.delete(schema.venues).where(inArray(schema.venues.name, venueNames));
    await db.$client.end();
  });

  it("leaves a venue for the next run when the lookup limit is reached", async () => {
    const venue = { name: `Queued ${tag} Hall`, address: "1 Test St" };
    venueNames.push(venue.name);
    expect(await createVenueResolver(db, limitGeocoder(geocode, 0).geocode, log)(venue)).toBeNull();
    expect(await createVenueResolver(db, limitGeocoder(geocode, 1).geocode, log)(venue)).toMatchObject({ lat: 39.95, lng: -75.17 });
  });

  it("merges the same show from two sources and lets the higher-priority source own the fields", async () => {
    const a = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-lcc`, title: `Low Cut Connie ${tag}`, priceMin: 25 }));
    expect(a.result).toBe("inserted");

    const b = await store(
      ev({
        sourceId: "ticketmaster",
        externalId: `${tag}-tm`,
        title: `Low Cut Connie ${tag}: Tour 2027`,
        startsAt: new Date(start.getTime() + 30 * 60_000),
        venue: { name: "Underground Arts", address: "1200 Callowhill St", lat: 39.9604, lng: -75.1581 },
        imageUrl: "https://example.com/x.jpg",
      }),
    );
    expect(b).toMatchObject({ result: "merged", event: { id: a.event!.id, title: `Low Cut Connie ${tag}: Tour 2027`, imageUrl: "https://example.com/x.jpg" } });

    // The venue site runs again: it is no longer the owner, so it only fills gaps.
    const c = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-lcc`, title: `Low Cut Connie ${tag}`, description: "Rock and roll." }));
    expect(c).toMatchObject({ result: "updated", event: { id: a.event!.id, title: `Low Cut Connie ${tag}: Tour 2027`, description: "Rock and roll." } });
  });

  it("keeps different shows at the same place and time apart", async () => {
    const a = await store(ev({ sourceId: "ticketmaster", externalId: `${tag}-a`, title: `Matinee Quartet ${tag}` }));
    const b = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-b`, title: `Drag Brunch Spectacular ${tag}x` }));
    expect(a.event!.id).not.toBe(b.event!.id);
  });

  it("geocodes a new venue once and reuses it on later runs", async () => {
    const venue = { name: venueNames[0]!, city: "Philadelphia", region: "PA" };
    const resolve = createVenueResolver(db, geocode, log);
    const first = await store(ev({ sourceId: "free-library", externalId: `${tag}-fl1`, title: `Story ${tag}`, venue }), resolve);
    await store(ev({ sourceId: "free-library", externalId: `${tag}-fl2`, title: `Chess ${tag}`, venue }), resolve);
    await store(ev({ sourceId: "free-library", externalId: `${tag}-fl3`, title: `Yoga ${tag}`, venue }));
    expect(geocodeCalls.filter((q) => q.startsWith("Testbranch"))).toHaveLength(1);
    const [loc] = await db.execute<{ lat: number }>(sql`select ST_Y(location) as lat from events where id = ${first.event!.id}`);
    expect(loc!.lat).toBeCloseTo(39.95);
  });

  it("skips events whose venue can't be placed, and doesn't retry the geocode every run", async () => {
    const venue = { name: venueNames[1]! };
    expect((await store(ev({ sourceId: "free-library", externalId: `${tag}-nw1`, title: "Lost", venue }))).result).toBe("no-venue");
    expect((await store(ev({ sourceId: "free-library", externalId: `${tag}-nw2`, title: "Lost again", venue }))).result).toBe("no-venue");
    expect(geocodeCalls.filter((q) => q.startsWith("Nowhere"))).toHaveLength(1);
  });

  it("re-geocodes hand-placed venues and moves their events", async () => {
    const venue = { name: venueNames[2]!, address: "100 Test St", lat: 39.97, lng: -75.15 };
    const { event } = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-mis`, title: `Misplaced ${tag}`, venue }));
    const moved = await regeocodeVenues(db, async (q) => (q.startsWith("Misplaced") ? { lat: 39.96, lng: -75.15 } : null), log);
    expect(moved).toBe(1);
    const [row] = await db.execute<{ lat: number }>(sql`select ST_Y(location) as lat from events where id = ${event!.id}`);
    expect(row!.lat).toBeCloseTo(39.96);
  });
});
