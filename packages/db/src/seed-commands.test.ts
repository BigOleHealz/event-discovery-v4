import { eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "./client";
import { toPoint } from "./geo";
import { events, eventSources, sources } from "./schema";
import { clearSamples } from "./seed-clear";
import { SEED_SOURCES } from "./seed-data";
import { seedReference } from "./seed-reference";

it("keeps the sample source out of the reference data", () => {
  expect(SEED_SOURCES.map((s) => s.id)).not.toContain("seed");
});

// Runs against the seeded database. Each test rolls back, so other test files still see the samples.
describe.skipIf(!process.env.DATABASE_URL)("seed commands (database)", () => {
  const db = createDb(process.env.DATABASE_URL!);
  afterAll(() => db.$client.end());

  async function rolledBack(fn: (tx: Database) => Promise<void>) {
    const rollback = new Error("rollback");
    await db
      .transaction(async (tx) => {
        await fn(tx as unknown as Database);
        throw rollback;
      })
      .catch((err) => {
        if (err !== rollback) throw err;
      });
  }

  it("leaves a source that was switched off alone", () =>
    rolledBack(async (tx) => {
      await tx.update(sources).set({ enabled: false }).where(eq(sources.id, "free-library"));
      await seedReference(tx);
      const [row] = await tx.select().from(sources).where(eq(sources.id, "free-library"));
      expect(row!.enabled).toBe(false);
    }));

  it("clears samples but keeps imported events, including ones merged into a sample", () =>
    rolledBack(async (tx) => {
      const tag = `clear-${Date.now()}`;
      const base = { categoryId: "music", startsAt: new Date(), location: toPoint(-75.16, 39.95) as never };
      const add = async (name: string, dedupeKey: string, sourceIds: string[]) => {
        const [row] = await tx.insert(events).values({ ...base, title: `${tag} ${name}`, dedupeKey }).returning({ id: events.id });
        for (const sourceId of sourceIds) await tx.insert(eventSources).values({ eventId: row!.id, sourceId, externalId: `${tag}-${name}` });
        return row!.id;
      };
      const sample = await add("sample", `seed:${tag}-a`, ["seed"]);
      const orphan = await add("orphan", `seed:${tag}-b`, []);
      const merged = await add("merged", `seed:${tag}-c`, ["seed", "city-winery"]);
      const real = await add("real", `${tag}-d`, ["city-winery"]);

      await clearSamples(tx);

      const left = await tx.select().from(events).where(inArray(events.id, [sample, orphan, merged, real]));
      expect(left.map((e) => e.id).sort()).toEqual([merged, real].sort());
      expect(await tx.select().from(events).where(like(events.title, "Sample:%"))).toEqual([]);
      expect(await tx.select().from(events).where(like(events.dedupeKey, "seed:%"))).toEqual([]);
      const links = await tx.select().from(eventSources).where(eq(eventSources.eventId, merged));
      expect(links.map((l) => l.sourceId)).toEqual(["city-winery"]);
    }));
});
