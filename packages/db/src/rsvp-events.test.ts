import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { toPoint } from "./geo";
import { findRsvpEvents, setRsvp } from "./queries";
import * as schema from "./schema";

const HOUR = 3_600_000;

// Needs a migrated and seeded database, as in CI.
describe.skipIf(!process.env.DATABASE_URL)("findRsvpEvents", () => {
  const db = createDb(process.env.DATABASE_URL!);
  const tag = crypto.randomUUID();
  const [me, friend] = [`me-${tag}`, `friend-${tag}`];
  // Far from the places other test files search, since they run at the same time.
  const ids: string[] = [];

  async function addEvent(title: string, startHours: number, over: Partial<typeof schema.events.$inferInsert> = {}) {
    const startsAt = new Date(Date.now() + startHours * HOUR);
    const [row] = await db
      .insert(schema.events)
      .values({ title, categoryId: "music", startsAt, location: toPoint(-30, -30) as never, dedupeKey: `${tag}-${title}`, ...over })
      .returning({ id: schema.events.id });
    ids.push(row!.id);
    return row!.id;
  }

  beforeAll(async () => {
    await db.insert(schema.user).values([me, friend].map((id) => ({ id, name: id, email: `${id}@example.test` })));
  });
  afterAll(async () => {
    await db.delete(schema.user).where(inArray(schema.user.id, [me, friend]));
    await db.delete(schema.events).where(inArray(schema.events.id, ids));
    await db.$client.end();
  });

  it("lists the user's own answers, soonest first, whatever happened to the event", async () => {
    await setRsvp(db, me, await addEvent("later", 72), "interested");
    await setRsvp(db, me, await addEvent("cancelled", 48, { status: "cancelled" }), "going");
    await setRsvp(db, me, await addEvent("running", -240, { endsAt: new Date(Date.now() + HOUR) }), "going");
    await setRsvp(db, me, await addEvent("long over", -240), "going");
    await setRsvp(db, friend, await addEvent("friend's", 24), "going");
    const cleared = await addEvent("changed my mind", 24);
    await setRsvp(db, me, cleared, "going");
    await setRsvp(db, me, cleared, null);

    const mine = await findRsvpEvents(db, me);
    expect(mine.map((e) => [e.title, e.rsvp, e.status])).toEqual([
      ["running", "going", "scheduled"],
      ["cancelled", "going", "cancelled"],
      ["later", "interested", "scheduled"],
    ]);
  });
});
