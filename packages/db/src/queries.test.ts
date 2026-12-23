import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { toPoint } from "./geo";
import { artistKey } from "./artists";
import {
  addUserArtist, findEventById, findEventsInBounds, findUpcomingArtists, getInterestSignals, getRsvp, recommendEvents, removeUserArtist,
  setPickedCategories, setRsvp,
} from "./queries";
import * as schema from "./schema";
import { hoursForTimeOfDay } from "./types";

describe("hoursForTimeOfDay", () => {
  it("expands windows and wraps night past midnight", () => {
    expect(hoursForTimeOfDay(["night"])).toEqual([0, 1, 2, 3, 4, 21, 22, 23]);
    expect(hoursForTimeOfDay(["morning", "afternoon"])).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  });
  it("covers the whole day with all four windows", () => {
    expect(hoursForTimeOfDay(["morning", "afternoon", "evening", "night"])).toHaveLength(24);
  });
});

// Runs against the seeded database (CI migrates and seeds before `pnpm test`).
describe.skipIf(!process.env.DATABASE_URL)("findEventsInBounds filters", () => {
  const db = createDb(process.env.DATABASE_URL!);
  afterAll(() => db.$client.end());

  const phillyBox: [number, number, number, number] = [-75.3, 39.85, -75.0, 40.05];
  const search = async (extra: Partial<Parameters<typeof findEventsInBounds>[1]> = {}) =>
    (await findEventsInBounds(db, { bbox: phillyBox, from: new Date(0), ...extra })).events;

  it("finds one event by id in full, plus its status", async () => {
    const [first] = await search();
    expect(await findEventById(db, first!.id)).toMatchObject({ ...first, description: expect.any(String), status: "scheduled" });
    expect(await findEventById(db, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("finds an event by id even when it is cancelled", async () => {
    const [first] = await search();
    await db
      .transaction(async (tx) => {
        await tx.update(schema.events).set({ status: "cancelled" }).where(eq(schema.events.id, first!.id));
        expect((await findEventById(tx as unknown as typeof db, first!.id))?.status).toBe("cancelled");
        throw new Error("undo");
      })
      .catch((e: Error) => {
        if (e.message !== "undo") throw e;
      });
  });

  it("narrows by category", async () => {
    const all = await search();
    const music = await search({ categoryIds: ["music"] });
    expect(music.length).toBeGreaterThan(0);
    expect(music.length).toBeLessThan(all.length);
    expect(music.every((e) => e.categoryId === "music")).toBe(true);
  });

  it("narrows by time of day in the given zone", async () => {
    const evening = await search({ timeOfDay: ["evening"], timeZone: "America/New_York" });
    expect(evening.length).toBeGreaterThan(0);
    for (const e of evening) {
      const hour = Number(
        new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" }).format(
          new Date(e.startsAt),
        ),
      );
      expect(hour).toBeGreaterThanOrEqual(17);
      expect(hour).toBeLessThan(21);
    }
  });

  it("narrows by distance from a point", async () => {
    const all = await search();
    // City Hall; the stadiums and Fillmore are several km away, Centre City venues are not.
    const near = await search({ near: { lng: -75.1652, lat: 39.9526, radiusKm: 1.5 } });
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThan(all.length);
  });

  it("narrows by keywords, with typos, together with the other filters", async () => {
    const [first] = await search({ categoryIds: ["music"] });
    const found = await findEventsInBounds(db, { bbox: phillyBox, from: new Date(0), keywords: first!.title });
    expect(found.events.map((e) => e.id)).toContain(first!.id);
    expect(found.total).toBe(found.events.length);
    expect(found.events[0]).not.toHaveProperty("description");
    expect((await search({ keywords: first!.title, categoryIds: ["sports"] })).map((e) => e.id)).not.toContain(first!.id);
    expect((await search({ keywords: "filmore" })).every((e) => /fillmore/i.test(`${e.title} ${e.venueName}`))).toBe(true);
    expect(await search({ keywords: "zzqqxx" })).toEqual([]);
  });

  it("narrows by end date", async () => {
    const all = await search({ from: new Date() });
    const soon = await search({ from: new Date(), to: new Date(Date.now() + 36 * 3600_000) });
    expect(soon.length).toBeLessThan(all.length);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("findEventsInBounds with many events", () => {
  const db = createDb(process.env.DATABASE_URL!);
  // An empty patch of ocean, so other events in the database don't change the counts.
  const bbox: [number, number, number, number] = [-40.1, 29.9, -39.9, 30.1];
  const prefix = `test-many-${Date.now()}`;
  const TOTAL = 620;
  const start = Date.now() + 86_400_000;

  beforeAll(async () => {
    await db.insert(schema.events).values(
      Array.from({ length: TOTAL }, (_, i) => ({
        title: `Many ${i}`,
        description: "Only in the full event",
        categoryId: i % 2 ? "music" : "comedy",
        startsAt: new Date(start + i * 60_000),
        location: toPoint(-40, 30) as never,
        dedupeKey: `${prefix}-${i}`,
      })),
    );
  });
  afterAll(async () => {
    await db.delete(schema.events).where(like(schema.events.dedupeKey, `${prefix}-%`));
    await db.$client.end();
  });

  it("returns every match, including the latest, with the true total", async () => {
    const { events, total } = await findEventsInBounds(db, { bbox });
    expect(total).toBe(TOTAL);
    expect(events).toHaveLength(TOTAL);
    expect(events.at(-1)!.title).toBe(`Many ${TOTAL - 1}`);
  });

  it("counts matches past the limit with the same filters", async () => {
    const { events, total } = await findEventsInBounds(db, { bbox, categoryIds: ["music"], limit: 100 });
    expect(events).toHaveLength(100);
    expect(total).toBe(TOTAL / 2);
  });

  it("keeps the true keyword total past the limit", async () => {
    const { events, total } = await findEventsInBounds(db, { bbox, keywords: "many", limit: 100 });
    expect(events).toHaveLength(100);
    expect(total).toBe(TOTAL);
  });

  it("leaves the description to findEventById", async () => {
    const { events } = await findEventsInBounds(db, { bbox, limit: 1 });
    expect(events[0]).not.toHaveProperty("description");
    expect(await findEventById(db, events[0]!.id)).toMatchObject({ description: "Only in the full event" });
  });
});

describe.skipIf(!process.env.DATABASE_URL)("recommendEvents", () => {
  const db = createDb(process.env.DATABASE_URL!);
  const userId = `test-recs-${Date.now()}`;
  const cityHall = { lng: -75.1652, lat: 39.9526, radiusKm: 25 };

  beforeAll(async () => {
    await db.insert(schema.user).values({ id: userId, name: "Recs test", email: `${userId}@example.test` });
  });
  afterAll(async () => {
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await db.$client.end();
  });

  it("has nothing to rank on before the user picks or RSVPs", async () => {
    const recs = await recommendEvents(db, { userId, near: cityHall });
    expect(recs).toEqual({ hasInterests: false, filterMatchesInterests: true, events: [] });
  });

  it("ranks picked and RSVPed categories and hides events already RSVPed", async () => {
    await setPickedCategories(db, userId, ["music", "not-a-category"]);
    const [standup] = await db
      .select({ id: schema.events.id })
      .from(schema.events)
      .where(eq(schema.events.categoryId, "comedy"));
    await setRsvp(db, userId, standup!.id, "going");
    expect(await getRsvp(db, userId, standup!.id)).toBe("going");

    const signals = await getInterestSignals(db, userId);
    expect(signals.picked).toEqual(["music"]);
    expect(signals.rsvps).toEqual([{ categoryId: "comedy", going: 1, interested: 0 }]);

    const recs = await recommendEvents(db, { userId, near: cityHall, from: new Date(Date.now() - 86_400_000) });
    expect(recs.hasInterests).toBe(true);
    expect(recs.events.length).toBeGreaterThan(0);
    expect(recs.events.every((e) => ["music", "comedy"].includes(e.categoryId))).toBe(true);
    expect(recs.events.some((e) => e.id === standup!.id)).toBe(false);
    const scores = recs.events.map((e) => e.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);

    const musicOnly = await recommendEvents(db, { userId, near: cityHall, categoryIds: ["music", "sports"] });
    expect(musicOnly.events.length).toBeGreaterThan(0);
    expect(musicOnly.events.every((e) => e.categoryId === "music")).toBe(true);

    const notMine = await recommendEvents(db, { userId, near: cityHall, categoryIds: ["sports"] });
    expect(notMine).toEqual({ hasInterests: true, filterMatchesInterests: false, events: [] });

    const evenings = await recommendEvents(db, {
      userId,
      near: cityHall,
      from: new Date(Date.now() - 86_400_000),
      timeOfDay: ["morning"],
      timeZone: "America/New_York",
    });
    // Seeded music events all start in the evening.
    expect(evenings.events.filter((e) => e.categoryId === "music")).toEqual([]);

    const tomorrowOnly = await recommendEvents(db, {
      userId,
      near: cityHall,
      from: new Date(),
      to: new Date(Date.now() + 36 * 3600_000),
    });
    expect(tomorrowOnly.events.length).toBeLessThan(recs.events.length);

    await setRsvp(db, userId, standup!.id, null);
    expect(await getRsvp(db, userId, standup!.id)).toBeNull();
  });
});

describe.skipIf(!process.env.DATABASE_URL)("liked artists", () => {
  const db = createDb(process.env.DATABASE_URL!);
  const tag = `${Date.now()}`;
  const userId = `test-artists-${tag}`;
  // An empty patch of ocean, so other events in the database don't get in the way.
  const near = { lng: -41, lat: 31, radiusKm: 25 };
  const day = 86_400_000;
  /** Names no real event has. */
  const low = `Low${tag}`;
  const lowCut = `Low${tag} Cut Connie`;

  async function addEvent(title: string, days: number, artists: string[], over: { categoryId?: string; status?: "cancelled" } = {}) {
    const [row] = await db
      .insert(schema.events)
      .values({
        title,
        categoryId: "music",
        startsAt: new Date(Date.now() + days * day),
        location: toPoint(near.lng, near.lat) as never,
        dedupeKey: `artists-${tag}-${title}`,
        ...over,
      })
      .returning({ id: schema.events.id });
    // Two sources that both name the artist must not show the event twice.
    const rows = ["city-winery", "ticketmaster"].flatMap((sourceId) =>
      artists.map((name) => ({ eventId: row!.id, sourceId, artistKey: artistKey(name), name })),
    );
    if (rows.length) await db.insert(schema.eventArtists).values(rows);
    return row!.id;
  }
  let connie: string;
  let later: string;
  let plain: string;

  beforeAll(async () => {
    await db.insert(schema.user).values({ id: userId, name: "Artists test", email: `${userId}@example.test` });
    plain = await addEvent("Someone else", 1, []);
    connie = await addEvent("Connie", 5, [lowCut]);
    later = await addEvent("Low, much later", 75, [low, "Opener"]);
    await addEvent("Cancelled", 3, [low], { status: "cancelled" });
  });
  afterAll(async () => {
    await db.delete(schema.events).where(like(schema.events.dedupeKey, `artists-${tag}-%`));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await db.$client.end();
  });

  const picks = async (extra: Partial<Parameters<typeof recommendEvents>[1]> = {}) => recommendEvents(db, { userId, near, ...extra });

  it("suggests upcoming artists by the start of any word, beginnings of names first", async () => {
    expect((await findUpcomingArtists(db, `low${tag}`)).map((a) => a.name)).toEqual([lowCut, low]);
    expect((await findUpcomingArtists(db, " CUT conn")).map((a) => a.name)).toContain(lowCut);
    expect(await findUpcomingArtists(db, `ow${tag}`)).toEqual([]);
    expect(await findUpcomingArtists(db, "%")).toEqual([]);
    expect(await findUpcomingArtists(db, " ")).toEqual([]);
  });

  it("recommends by whole name only, beyond the usual 30 days", async () => {
    await addUserArtist(db, userId, `the ${low.toUpperCase()}`);
    await addUserArtist(db, userId, low); // the same artist again
    expect((await getInterestSignals(db, userId)).artists).toEqual([`the ${low.toUpperCase()}`]);
    const recs = await picks();
    expect(recs).toMatchObject({ hasInterests: true, filterMatchesInterests: true });
    expect(recs.events.map((e) => e.id)).toEqual([later]);
    expect(recs.events[0]!.reasons[0]).toBe(`You like the ${low.toUpperCase()}`);
  });

  it("obeys the date and category filters", async () => {
    expect((await picks({ to: new Date(Date.now() + 10 * day) })).events).toEqual([]);
    expect((await picks({ categoryIds: ["music"] })).events.map((e) => e.id)).toEqual([later]);
    expect(await picks({ categoryIds: ["sports"] })).toEqual({ hasInterests: true, filterMatchesInterests: false, events: [] });
  });

  it("ranks artists before picked categories, and forgets removed ones", async () => {
    await setPickedCategories(db, userId, ["music"]);
    // These events have no venue, which counts as one venue, so only one other fits beside the artist's.
    expect((await picks()).events.map((e) => e.id)).toEqual([later, plain]);
    await removeUserArtist(db, userId, low);
    expect((await picks()).events.map((e) => e.id)).toEqual([plain, connie]);
  });

  it("deletes a user's artists with the user", async () => {
    await addUserArtist(db, userId, low);
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    expect(await db.$count(schema.userArtists, eq(schema.userArtists.userId, userId))).toBe(0);
  });
});
