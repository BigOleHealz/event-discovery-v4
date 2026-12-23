import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { toPoint } from "./geo";
import { findEventById } from "./queries";
import * as schema from "./schema";

const DAY = 86_400_000;

// Needs a migrated and seeded database, as in CI.
describe.skipIf(!process.env.DATABASE_URL)("an event's other dates", () => {
  const db = createDb(process.env.DATABASE_URL!);
  const tag = crypto.randomUUID();
  let here: string;
  let elsewhere: string;

  beforeAll(async () => {
    const rows = await db
      .insert(schema.venues)
      .values(["Here", "Elsewhere"].map((n) => ({ name: `${n} ${tag}` })))
      .returning({ id: schema.venues.id });
    [here, elsewhere] = rows.map((r) => r.id) as [string, string];
  });
  afterAll(async () => {
    await db.delete(schema.events).where(inArray(schema.events.venueId, [here, elsewhere]));
    await db.delete(schema.venues).where(inArray(schema.venues.id, [here, elsewhere]));
    await db.$client.end();
  });

  async function addEvent(days: number, over: Partial<typeof schema.events.$inferInsert> = {}) {
    const [row] = await db
      .insert(schema.events)
      .values({
        title: "Pete Davidson",
        categoryId: "comedy",
        startsAt: new Date(Date.now() + days * DAY),
        venueId: here,
        // Far from the places other test files search, since they run at the same time.
        location: toPoint(-30, -30) as never,
        dedupeKey: crypto.randomUUID(),
        ...over,
      })
      .returning({ id: schema.events.id });
    return row!.id;
  }
  const otherDates = async (id: string) => (await findEventById(db, id))!.otherDates.map((e) => e.id);

  it("are the next times the same title is on at the same venue", async () => {
    const third = await addEvent(3);
    const first = await addEvent(1);
    const second = await addEvent(2, { title: "PETE DAVIDSON" });
    const past = await addEvent(-1);
    await addEvent(1.1, { title: "Pete Holmes" });
    await addEvent(1.2, { venueId: elsewhere });
    await addEvent(1.3, { status: "cancelled" });

    expect(await otherDates(first)).toEqual([second, third]);
    expect(await otherDates(second)).toEqual([first, third]);
    // Useful from a date that has passed, too.
    expect(await otherDates(past)).toEqual([first, second, third]);

    for (let i = 4; i < 12; i++) await addEvent(i);
    expect(await otherDates(first)).toHaveLength(6);

    await db.update(schema.events).set({ venueId: null }).where(eq(schema.events.id, third));
    expect(await otherDates(third)).toEqual([]);
    await db.delete(schema.events).where(eq(schema.events.id, third));
  });
});
