import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { findEventById, findEventsInBounds, getInterestSignals, getRsvp, recommendEvents, setPickedCategories, setRsvp } from "./queries";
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
  const search = (extra: Partial<Parameters<typeof findEventsInBounds>[1]> = {}) =>
    findEventsInBounds(db, { bbox: phillyBox, from: new Date(0), ...extra });

  it("finds one event by id in the same shape, plus its status", async () => {
    const [first] = await search();
    expect(await findEventById(db, first!.id)).toEqual({ ...first, status: "scheduled" });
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

  it("narrows by end date", async () => {
    const all = await search({ from: new Date() });
    const soon = await search({ from: new Date(), to: new Date(Date.now() + 36 * 3600_000) });
    expect(soon.length).toBeLessThan(all.length);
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
