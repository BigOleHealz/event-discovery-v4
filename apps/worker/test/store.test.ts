import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database, eq, inArray, schema, sql } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { parseLocalIso } from "../src/lib/time";
import { type Geocoder, limitGeocoder } from "../src/pipeline/geocode";
import { createVenueResolver, mergeEvents, regeocodeVenues, upsertEvent } from "../src/pipeline/store";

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

  async function store(e: NormalizedEvent & { categoryId: CategoryId }, resolve = createVenueResolver(db, geocode, log), liveIds?: Set<string>) {
    const venue = await resolve(e.venue);
    if (!venue) return { result: "no-venue" as const };
    const result = await upsertEvent(db, e, venue, liveIds);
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

  /** 7 PM in Philadelphia, a different day for each test so their events never meet. */
  const evening = (day: number, minutes = 0) => {
    const d = new Date(start.getTime() + day * 86_400_000).toISOString().slice(0, 10);
    return new Date(parseLocalIso(`${d}T19:00:00`)!.getTime() + minutes * 60_000);
  };
  const midnight = (day: number) => evening(day, -19 * 60);

  it("keeps an early and a late show apart when another source lists both an hour off", async () => {
    const title = `Two Sets ${tag}`;
    const early = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-early`, title, startsAt: evening(1) }));
    const late = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-late`, title, startsAt: evening(1, 90) }));
    expect(late.result).toBe("inserted");

    const tmEarly = ev({ sourceId: "ticketmaster", externalId: `${tag}-tme`, title, startsAt: evening(1, 60) });
    const tmLate = ev({ sourceId: "ticketmaster", externalId: `${tag}-tml`, title, startsAt: evening(1, 150) });
    // 60 minutes from the early show and 30 from the late one: not clear yet, so not merged.
    expect((await store(tmEarly)).result).toBe("inserted");
    expect((await store(tmLate)).event!.id).toBe(late.event!.id);
    // The next run settles it, because the late show is spoken for.
    expect(await store(tmEarly)).toMatchObject({ result: "merged", event: { id: early.event!.id } });
    expect((await store(tmLate)).event!.id).toBe(late.event!.id);
  });

  it("matches a listing without a start time by its date, and keeps the known time", async () => {
    const title = `Timeless ${tag}`;
    const tba = ev({ sourceId: "ticketmaster", externalId: `${tag}-tba`, title, startsAt: midnight(3) });
    const a = await store(tba);
    const b = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-timed`, title, startsAt: evening(3) }));
    expect(b).toMatchObject({ result: "merged", event: { id: a.event!.id, startsAt: evening(3) } });
    expect((await store(tba)).event!.startsAt).toEqual(evening(3));
  });

  it("doesn't guess which of two shows a listing without a start time is", async () => {
    const title = `Unclear ${tag}`;
    await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-u1`, title, startsAt: evening(5) }));
    await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-u2`, title, startsAt: evening(5, 150) }));
    expect((await store(ev({ sourceId: "ticketmaster", externalId: `${tag}-u3`, title, startsAt: midnight(5) }))).result).toBe("inserted");
  });

  it("follows an event whose id and title changed, but only once the old id is gone", async () => {
    const at = { sourceId: "jsonld-venues", startsAt: evening(7) };
    const a = await store(ev({ ...at, externalId: `${tag}-old`, title: `Renamed Band ${tag}` }));
    const renamed = ev({ ...at, externalId: `${tag}-new`, title: `Renamed Band ${tag} (sold out)` });
    expect((await store(renamed, undefined, new Set([`${tag}-new`]))).event!.id).toBe(a.event!.id);
    const both = ev({ ...at, externalId: `${tag}-new2`, title: `Renamed Band ${tag} upstairs` });
    expect((await store(both, undefined, new Set([`${tag}-new`, `${tag}-new2`]))).result).toBe("inserted");
  });

  it("matches a misplaced pin by the venue's name", async () => {
    const title = `Far Pin ${tag}`;
    const at = (name: string, lat: number) => ({ title, startsAt: evening(9), venue: { name: `${name} ${tag}`, address: `${lat} Test St`, lat, lng: -75.16 } });
    venueNames.push(`Pin Hall ${tag}`, `The Pin Hall Philadelphia ${tag}`, `Other Room ${tag}`);
    const a = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-p1`, ...at("Pin Hall", 39.95) }));
    const b = await store(ev({ sourceId: "ticketmaster", externalId: `${tag}-p2`, ...at("The Pin Hall Philadelphia", 39.955) }));
    expect(b).toMatchObject({ result: "merged", event: { id: a.event!.id } });
    expect((await store(ev({ sourceId: "free-library", externalId: `${tag}-p3`, ...at("Other Room", 39.955 + 0.005) }))).result).toBe("inserted");
  });

  it("doesn't join a new show to a rescheduled one that has its old date in its key", async () => {
    const show = { sourceId: "jsonld-venues", title: `Residency ${tag}` };
    const a = await store(ev({ ...show, externalId: `${tag}-r1`, startsAt: evening(11) }));
    await store(ev({ ...show, externalId: `${tag}-r1`, startsAt: evening(13) }));
    const b = await store(ev({ ...show, externalId: `${tag}-r2`, startsAt: evening(11) }));
    expect(b.result).toBe("inserted");
    expect(b.event!.id).not.toBe(a.event!.id);
  });

  it("combines two stored events once a corrected title shows they are one, with their RSVPs and invites", async () => {
    const at = evening(15);
    const venueSide = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-m1`, title: "Private party", startsAt: at, description: "Doors at 6." }));
    const tm = ev({ sourceId: "ticketmaster", externalId: `${tag}-m2`, title: `Mystery Guest ${tag}`, startsAt: at });
    const tmSide = await store(tm);
    expect(tmSide.event!.id).not.toBe(venueSide.event!.id);

    const [host, ana, ben] = ["host", "ana", "ben"].map((n) => `${tag}-${n}`) as [string, string, string];
    await db.insert(schema.user).values([host, ana, ben].map((id) => ({ id, name: id, email: `${id}@example.test` })));
    try {
      const invite = async (eventId: string, n: number) =>
        (await db.insert(schema.invites).values({ token: `${tag}-${n}`, inviterId: host, eventId, channel: "link" }).returning())[0]!.id;
      const [old, kept] = [tmSide.event!.id, venueSide.event!.id];
      const oldInvite = await invite(old, 1);
      await invite(kept, 2);
      await db.insert(schema.rsvps).values([
        { userId: ana, eventId: old, status: "going", inviteId: oldInvite },
        { userId: ana, eventId: kept, status: "interested" },
        { userId: ben, eventId: kept, status: "going" },
        { userId: host, eventId: old, status: "interested" },
      ]);

      const merged = await store(ev({ sourceId: "jsonld-venues", externalId: `${tag}-m1`, title: `Mystery Guest ${tag} + support`, startsAt: at }));
      // The side with more RSVPs and invites keeps its address; Ticketmaster still owns the title.
      expect(merged).toMatchObject({ result: "merged", event: { id: kept, title: `Mystery Guest ${tag}`, description: "Doors at 6." } });
      expect(await db.select().from(schema.events).where(eq(schema.events.id, old))).toEqual([]);
      const rsvps = await db.select().from(schema.rsvps).where(eq(schema.rsvps.eventId, kept)).orderBy(schema.rsvps.userId);
      expect(rsvps.map((r) => [r.userId, r.status, r.inviteId])).toEqual([
        [ana, "going", oldInvite],
        [ben, "going", null],
        [host, "interested", null],
      ]);
      expect(await db.select().from(schema.invites).where(eq(schema.invites.eventId, kept))).toHaveLength(2);
      expect(await store(tm)).toMatchObject({ result: "updated", event: { id: kept } });
    } finally {
      await db.delete(schema.user).where(inArray(schema.user.id, [host, ana, ben]));
    }
  });

  it("takes a start time from either side when combining", async () => {
    const at = { sourceId: "jsonld-venues", title: `Merge Time ${tag}` };
    const a = await store(ev({ ...at, externalId: `${tag}-mt1`, startsAt: midnight(17) }));
    const b = await store(ev({ ...at, externalId: `${tag}-mt2`, startsAt: evening(17) }));
    const keep = await mergeEvents(db, a.event!.id, b.event!.id);
    const [row] = await db.select().from(schema.events).where(eq(schema.events.id, keep));
    expect(row!.startsAt).toEqual(evening(17));
  });

  it("keeps each source's artists, replaces them on the next run and moves them when combining", async () => {
    const at = new Date(start.getTime() + 20 * 86_400_000);
    const names = async (id: string) =>
      (await db.select({ name: schema.eventArtists.name }).from(schema.eventArtists).where(eq(schema.eventArtists.eventId, id))).map((r) => r.name).sort();
    const venueShow = ev({ sourceId: "jsonld-venues", externalId: `${tag}-ar1`, title: `Artist ${tag} + Opener ${tag}`, startsAt: at });
    const a = await store(venueShow);
    expect(await names(a.event!.id)).toEqual([`Artist ${tag}`, `Opener ${tag}`]);

    await store(ev({ sourceId: "ticketmaster", externalId: `${tag}-ar2`, title: `Artist ${tag}`, performers: [`Guest ${tag}`], startsAt: at }));
    await store({ ...venueShow, title: `Artist ${tag}` });
    expect(await names(a.event!.id)).toEqual([`Artist ${tag}`, `Artist ${tag}`, `Guest ${tag}`]);

    const b = await store(ev({ sourceId: "city-winery", externalId: `${tag}-ar3`, title: `Unrelated ${tag}zz`, startsAt: new Date(at.getTime() + 5 * 3_600_000) }));
    const keep = await mergeEvents(db, a.event!.id, b.event!.id);
    expect(await names(keep)).toEqual([`Artist ${tag}`, `Artist ${tag}`, `Guest ${tag}`, `Unrelated ${tag}zz`]);
  });
});
