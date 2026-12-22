import { sql } from "drizzle-orm";
import { CATEGORIES } from "./categories";
import { createDb, type Database } from "./client";
import { toPoint } from "./geo";
import { events, eventSources, sources, venues } from "./schema";
import { SAMPLE_SOURCE, SEED_EVENTS, SEED_VENUES } from "./seed-data";
import { seedReference } from "./seed-reference";

const TZ = "America/New_York";

/** A Date for `hour`:00 New York time, `day` days from today. */
export function nyDate(day: number, hour: number, now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  // Start from the UTC instant with the same wall-clock values, then correct by the zone offset.
  const guess = new Date(Date.UTC(y, m - 1, d + day, hour));
  const offsetName = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" })
    .formatToParts(guess)
    .find((p) => p.type === "timeZoneName")!.value; // e.g. "GMT-05:00"
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(offsetName);
  const offsetMin = match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
  return new Date(guess.getTime() - offsetMin * 60_000);
}

/** Made-up events at real venues, for local testing and CI only. Needs the reference data first. */
export async function seedSamples(db: Database) {
  await db
    .insert(sources)
    .values(SAMPLE_SOURCE)
    .onConflictDoUpdate({ target: sources.id, set: { name: sql`excluded.name`, kind: sql`excluded.kind` } });

  const venueIds = new Map<string, string>();
  for (const [key, v] of Object.entries(SEED_VENUES)) {
    const [row] = await db
      .insert(venues)
      .values({
        name: v.name,
        address: v.address,
        city: "Philadelphia",
        region: "PA",
        location: toPoint(v.lng, v.lat) as never,
        geocodedAt: new Date(),
      })
      .onConflictDoUpdate({ target: [venues.name, venues.address], set: { location: toPoint(v.lng, v.lat) as never } })
      .returning({ id: venues.id });
    venueIds.set(key, row!.id);
  }

  for (const e of SEED_EVENTS) {
    const v = SEED_VENUES[e.venue];
    const startsAt = nyDate(e.day, e.hour);
    const values = {
      title: e.title,
      description: `Made-up sample event at a real venue, for local testing. ${CATEGORIES.find((c) => c.id === e.categoryId)!.name}.`,
      categoryId: e.categoryId,
      startsAt,
      endsAt: new Date(startsAt.getTime() + e.hours * 3_600_000),
      venueId: venueIds.get(e.venue)!,
      location: toPoint(v.lng, v.lat) as never,
      priceMin: e.price ? String(e.price[0]) : null,
      priceMax: e.price ? String(e.price[1]) : null,
      currency: e.price ? "USD" : null,
      dedupeKey: `seed:${e.key}`,
    };
    const [row] = await db
      .insert(events)
      .values(values)
      .onConflictDoUpdate({ target: events.dedupeKey, set: { ...values, updatedAt: new Date() } })
      .returning({ id: events.id });
    await db
      .insert(eventSources)
      .values({ eventId: row!.id, sourceId: "seed", externalId: e.key })
      .onConflictDoUpdate({ target: [eventSources.sourceId, eventSources.externalId], set: { lastSeenAt: new Date() } });
  }

  console.log(`Seeded ${venueIds.size} venues and ${SEED_EVENTS.length} sample events.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = createDb();
  await seedReference(db);
  await seedSamples(db);
  await db.$client.end();
}
