import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = ReturnType<typeof createDb>;

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  const client = postgres(url, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    // Neon's pooled endpoint and other PgBouncer setups don't support prepared statements.
    prepare: process.env.DATABASE_PREPARE !== "false",
  });
  return drizzle(client, { schema, casing: "snake_case" });
}

const globalForDb = globalThis as unknown as { __eventDiscoveryDb?: Database };

/** Shared client; reused across hot reloads in dev. */
export function getDb(): Database {
  globalForDb.__eventDiscoveryDb ??= createDb();
  return globalForDb.__eventDiscoveryDb;
}
