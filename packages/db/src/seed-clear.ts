import { and, eq, inArray, like, ne, notExists, or, sql } from "drizzle-orm";
import { createDb, type Database } from "./client";
import { events, eventSources } from "./schema";
import { SAMPLE_SOURCE } from "./seed-data";

/**
 * Delete the sample events. An imported event can merge into a sample one; those
 * have a link from a real source too, so they stay and only lose their sample link.
 * Sample venues stay: they are real places and may hold real events.
 */
export async function clearSamples(db: Database) {
  return db.transaction(async (tx) => {
    const sampleLinks = tx.select({ id: eventSources.eventId }).from(eventSources).where(eq(eventSources.sourceId, SAMPLE_SOURCE.id));
    const realLinks = tx
      .select({ one: sql`1` })
      .from(eventSources)
      .where(and(eq(eventSources.eventId, events.id), ne(eventSources.sourceId, SAMPLE_SOURCE.id)));

    const deleted = await tx
      .delete(events)
      .where(and(or(inArray(events.id, sampleLinks), like(events.dedupeKey, "seed:%")), notExists(realLinks)))
      .returning({ id: events.id });

    // Whatever still has a sample link or key is a real event. Give it its own key,
    // or a later `pnpm db:seed` would overwrite it with the sample.
    const kept = await tx
      .update(events)
      .set({ dedupeKey: sql`'merged:' || ${events.id}` })
      .where(like(events.dedupeKey, "seed:%"))
      .returning({ id: events.id });
    await tx.delete(eventSources).where(eq(eventSources.sourceId, SAMPLE_SOURCE.id));

    return { deleted: deleted.length, kept: kept.length };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = createDb();
  const { deleted, kept } = await clearSamples(db);
  console.log(`Deleted ${deleted} sample events. Kept ${kept} that a real source also lists.`);
  await db.$client.end();
}
