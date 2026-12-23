import { createDb, eq, inArray, schema, sql } from "@event-discovery/db";
import { afterAll, describe, expect, it } from "vitest";
import type { SourceAdapter } from "../src/adapters/types";
import type { HttpClient } from "../src/lib/http";
import { isClosure, tidyTitle } from "../src/pipeline/listing";
import { runSource } from "../src/pipeline/run";
import { createVenueResolver, upsertEvent } from "../src/pipeline/store";

describe("isClosure", () => {
  it.each(["Closed for Holiday", "CLOSED", "We’re closed on Christmas Day", "Private Event", "Closed for a Private Party"])("leaves out %s", (title) =>
    expect(isClosure(title)).toBe(true),
  );
  it.each(["Closed Casket Activities", "Private Eventing: A Comedy", "The Enclosed", "Private Parts Live", "Closed Circuit: Film Night"])("keeps %s", (title) =>
    expect(isClosure(title)).toBe(false),
  );
});

describe("tidyTitle", () => {
  it.each([
    ["Special Event: Tisha Campbell", "Helium Comedy Club", "Tisha Campbell"],
    ["Show Title: Pianist Pete Malinverni & His Trio", "Chris' Jazz Cafe", "Pianist Pete Malinverni & His Trio"],
    ["Helium Presents: Michael Colyar", "Helium Comedy Club", "Michael Colyar"],
    ["City Winery Presents: Songwriters", "City Winery Philadelphia", "Songwriters"],
    // Someone else's name says who is behind the show.
    ["Neptune XXI Presents: The Nu Age Revolution", "City Winery Philadelphia", "Neptune XXI Presents: The Nu Age Revolution"],
    ["Zoso: The Ultimate Led Zeppelin Experience", "Ardmore Music Hall", "Zoso: The Ultimate Led Zeppelin Experience"],
    ["Special Event:", "Helium Comedy Club", "Special Event:"],
  ])("%s at %s", (title, venue, expected) => expect(tidyTitle(title, venue)).toBe(expected));
});

// Needs a migrated and seeded database, as in CI.
describe.skipIf(!process.env.DATABASE_URL)("importing over events stored under their old names", () => {
  const db = createDb();
  const tag = crypto.randomUUID();
  const venue = { name: `Helium ${tag} Club`, lat: 40.1, lng: -75.3 };
  const base = { sourceId: "jsonld-venues", categoryId: "comedy" as const, venue };
  const startsAt = new Date(Date.now() + 86_400_000);
  const ids = [`${tag}-show`, `${tag}-closed`];

  afterAll(async () => {
    const links = await db.select().from(schema.eventSources).where(inArray(schema.eventSources.externalId, ids));
    await db.delete(schema.events).where(inArray(schema.events.id, links.map((l) => l.eventId)));
    await db.delete(schema.venues).where(eq(schema.venues.name, venue.name));
    await db.$client.end();
  });

  it("renames the show in place, and doesn't see the closure", async () => {
    const resolveVenue = createVenueResolver(db, undefined, () => {});
    const listed = [
      { ...base, externalId: ids[0]!, title: `Special Event: Ana ${tag}`, startsAt },
      { ...base, externalId: ids[1]!, title: "Private Event", startsAt: new Date(startsAt.getTime() + 86_400_000) },
    ];
    const at = (await resolveVenue(venue))!;
    for (const e of listed) await upsertEvent(db, e, at);

    const adapter: SourceAdapter = {
      sourceId: "jsonld-venues",
      async *fetchEvents() {
        yield* listed;
      },
    };
    // An unknown source row, so that the real one's last run isn't overwritten.
    const report = await runSource(adapter, { id: tag, name: "X", baseUrl: null, config: {} }, {
      db, resolveVenue, dryRun: false,
      ctx: { signal: new AbortController().signal, http: {} as HttpClient, now: new Date(), until: new Date(Date.now() + 9e9), log: () => {} },
    });
    expect(report).toMatchObject({ fetched: 2, inserted: 0, updated: 1, merged: 0 });
    expect([...report.seenIds]).toEqual([ids[0]]);
    const stored = await db
      .select({ title: schema.events.title })
      .from(schema.events)
      .where(sql`${schema.events.venueId} = ${at.id}`)
      .orderBy(schema.events.startsAt);
    expect(stored.map((e) => e.title)).toEqual([`Ana ${tag}`, "Private Event"]);
  });
});
