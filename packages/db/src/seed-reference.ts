import { sql } from "drizzle-orm";
import { CATEGORIES } from "./categories";
import { createDb, type Database } from "./client";
import { categories, sources } from "./schema";
import { SEED_SOURCES } from "./seed-data";

/**
 * The rows the site and importer can't work without. Safe to repeat on a live
 * database: existing sources keep their `enabled` and `config` values.
 */
export async function seedReference(db: Database) {
  await db
    .insert(categories)
    .values(CATEGORIES.map((c, i) => ({ id: c.id, name: c.name, color: c.color, sortOrder: i })))
    .onConflictDoUpdate({
      target: categories.id,
      set: { name: sql`excluded.name`, color: sql`excluded.color`, sortOrder: sql`excluded.sort_order` },
    });

  await db
    .insert(sources)
    .values(SEED_SOURCES.map((s) => ({ ...s })))
    .onConflictDoUpdate({ target: sources.id, set: { name: sql`excluded.name`, kind: sql`excluded.kind` } });

  console.log(`Seeded ${CATEGORIES.length} categories and ${SEED_SOURCES.length} sources.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = createDb();
  await seedReference(db);
  await db.$client.end();
}
