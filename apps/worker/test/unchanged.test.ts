import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Database, eq, inArray, schema, sql } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { createVenueResolver, upsertEvent } from "../src/pipeline/store";
import { refreshUnchanged } from "../src/pipeline/unchanged";

/** Needs the PostGIS database with migrations and seed applied. */
describe.skipIf(!process.env.DATABASE_URL)("listings that are already stored as given (database)", () => {
  const { events, eventSources, venues } = schema;
  const tag = `q${Date.now().toString(36)}`;
  const start = new Date(Date.now() + 40 * 86_400_000);
  start.setUTCHours(1, 0, 0, 0);
  let db: Database;
  let n = 0;
  type Listing = NormalizedEvent & { categoryId: CategoryId };

  beforeAll(() => {
    db = createDb();
  });
  beforeEach(() => void n++);
  afterAll(async () => {
    await db.delete(events).where(sql`${events.title} like ${`%${tag}%`}`);
    await db.delete(venues).where(sql`${venues.name} like ${`${tag}%`}`);
    await db.$client.end();
  });

  const show = (over: Partial<Listing> = {}): Listing => ({
    sourceId: "jsonld-venues",
    externalId: `${tag}-${n}`,
    title: `Marah ${tag}`,
    description: "Doors at 7",
    categoryId: "music",
    startsAt: start,
    endsAt: new Date(start.getTime() + 7_200_000),
    url: "https://hall.test/marah",
    priceMin: 25.5,
    priceMax: 30,
    performers: ["Marah", "Low Cut Connie"],
    venue: { name: `${tag} Hall ${n}`, address: `${n} Test St`, lat: 39.7 + n / 40, lng: -75.3 },
    ...over,
  });
  const place = async (e: Listing) => ({ e, venue: (await createVenueResolver(db, undefined, () => {})(e.venue))! });
  const store = async (e: Listing) => {
    const { venue } = await place(e);
    return upsertEvent(db, e, venue);
  };
  const refresh = async (...list: Listing[]) => [...(await refreshUnchanged(db, list[0]!.sourceId, await Promise.all(list.map(place))))];
  const age = (e: Listing) => db.update(eventSources).set({ lastSeenAt: new Date(0) }).where(eq(eventSources.externalId, e.externalId));
  const seen = async (e: Listing) => {
    const [row] = await db.select().from(eventSources).where(eq(eventSources.externalId, e.externalId));
    return row!.lastSeenAt.getTime() > Date.now() - 60_000;
  };

  it("marks an unchanged listing as seen, and leaves a new one alone", async () => {
    await store(show());
    await age(show());
    expect(await refresh(show(), show({ externalId: `${tag}-new` }))).toEqual([show().externalId]);
    expect(await seen(show())).toBe(true);
  });

  it.each<[string, Partial<Listing>]>([
    ["title", { title: `Marah and friends ${tag}` }],
    ["description", { description: undefined }],
    ["category", { categoryId: "comedy" }],
    ["start", { startsAt: new Date(start.getTime() + 60_000) }],
    ["end", { endsAt: undefined }],
    ["url", { url: "https://hall.test/marah-2" }],
    ["source page", { sourceUrl: "https://hall.test/list" }],
    ["image", { imageUrl: "https://hall.test/marah.jpg" }],
    ["price", { priceMin: 26 }],
    ["status", { status: "cancelled" }],
    ["performers", { performers: ["Marah"] }],
    ["venue", { venue: { name: `${tag} Elsewhere`, address: "9 Other St", lat: 39.6, lng: -75.5 } }],
  ])("leaves a listing with another %s to the full upsert", async (_name, over) => {
    await store(show());
    await age(show());
    expect(await refresh(show(over))).toEqual([]);
    expect(await seen(show())).toBe(false);
  });

  it("leaves a hidden event to the full upsert", async () => {
    await store(show());
    const ids = db.select({ id: eventSources.eventId }).from(eventSources).where(eq(eventSources.externalId, show().externalId));
    await db.update(events).set({ status: "unlisted" }).where(inArray(events.id, ids));
    expect(await refresh(show())).toEqual([]);
  });

  it("leaves a listing to the full upsert when another source's event turns out to be the same", async () => {
    await store(show());
    const other = show({ sourceId: "free-library", externalId: `${tag}-${n}-b`, title: `Something else ${n}${tag}` });
    await store(other);
    expect(await refresh(show())).toEqual([show().externalId]);
    await db.update(events).set({ title: show().title }).where(eq(events.title, other.title));
    expect(await refresh(show())).toEqual([]);
    expect(await store(show())).toBe("merged");
  });

  it("skips a second source only when it has nothing to add", async () => {
    await store(show({ imageUrl: undefined }));
    const second = show({ sourceId: "free-library", externalId: `${tag}-${n}-b`, description: "Other words" });
    expect(await store(second)).toBe("merged");
    expect(await refresh(second)).toEqual([second.externalId]);
    expect(await refresh({ ...second, imageUrl: "https://library.test/marah.jpg" })).toEqual([]);
  });

  it("leaves two listings with one id to the full upsert", async () => {
    await store(show());
    expect(await refresh(show(), show())).toEqual([]);
  });
});
