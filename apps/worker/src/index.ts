import { createDb, eq, schema } from "@event-discovery/db";
import { ADAPTERS } from "./adapters";

/**
 * Ingestion entry point, run on a schedule (Render cron job), never on Vercel.
 * For now it only reports which enabled sources have adapters; the ingestion
 * workstream adds the pipeline (validate, geocode, categorise, dedupe, upsert).
 */
const db = createDb();
const enabled = await db.select().from(schema.sources).where(eq(schema.sources.enabled, true));

for (const source of enabled) {
  const adapter = ADAPTERS[source.id];
  console.log(`${source.id.padEnd(22)} ${adapter ? "ready" : source.kind === "seed" ? "seed data" : "no adapter yet"}`);
}

await db.$client.end();
