import { sql } from "drizzle-orm";

/**
 * SQL for a WGS84 point. Always write `location` columns with this: the
 * columns are SRID 4326, and Drizzle's own `{ x, y }` writer sends SRID 0,
 * which Postgres rejects.
 */
export function toPoint(lng: number, lat: number) {
  return sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`;
}
