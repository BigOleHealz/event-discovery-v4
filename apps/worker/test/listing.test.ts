import { createDb, eq, inArray, schema } from "@event-discovery/db";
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
  const ids = ["ana", "bea", "cy", "dee", "cy-tm"].map((id) => `${tag}-${id}`);

  afterAll(async () => {
    const links = await db.select().from(schema.eventSources).where(inArray(schema.eventSources.externalId, ids));
    await db.delete(schema.events).where(inArray(schema.events.id, links.map((l) => l.eventId)));
    await db.delete(schema.venues).where(eq(schema.venues.name, venue.name));
    await db.$client.end();
  });

  it("renames the show in place, and hides one that became a closure at once", async () => {
    const resolveVenue = createVenueResolver(db, undefined, () => {});
    const day = (n: number) => new Date(startsAt.getTime() + n * 86_400_000);
    const show = (n: number, title: string) => ({ ...base, externalId: ids[n]!, title: `${title} ${tag}`, startsAt: day(n) });
    const at = (await resolveVenue(venue))!;
    const stored = [show(0, "Special Event: Ana"), show(1, "Bea"), show(2, "Cy"), show(3, "Dee")];
    for (const e of stored) await upsertEvent(db, e, at);
    // Another source still lists Cy, and Dee was already called off.
    await upsertEvent(db, { ...stored[2]!, sourceId: "ticketmaster", externalId: ids[4]! }, at);
    await db.update(schema.events).set({ status: "cancelled" }).where(eq(schema.events.title, `Dee ${tag}`));

    const listed = [stored[0]!, ...stored.slice(1).map((e) => ({ ...e, title: "Private Event" }))];
    const adapter: SourceAdapter = {
      sourceId: "jsonld-venues",
      async *fetchEvents() {
        yield* listed;
      },
    };
    const run = (dryRun: boolean) =>
      runSource(adapter, { id: "jsonld-venues", name: "X", baseUrl: null, config: {} }, {
        db, resolveVenue, dryRun,
        ctx: { signal: new AbortController().signal, http: {} as HttpClient, now: new Date(), until: new Date(Date.now() + 9e9), log: () => {} },
      });
    const now = async () =>
      (
        await db
          .select({ title: schema.events.title, status: schema.events.status })
          .from(schema.events)
          .where(eq(schema.events.venueId, at.id))
          .orderBy(schema.events.startsAt)
      ).map((e) => `${e.title.replace(` ${tag}`, "")}: ${e.status}`);

    const before = await now();
    expect((await run(true)).unlisted).toBe(0);
    expect(await now()).toEqual(before);

    const report = await run(false);
    expect(report).toMatchObject({ fetched: 4, inserted: 0, updated: 1, merged: 0, unlisted: 1 });
    expect([...report.seenIds]).toEqual([ids[0]]);
    expect(await now()).toEqual(["Ana: scheduled", "Bea: unlisted", "Cy: scheduled", "Dee: cancelled"]);

    // Booked after all.
    await upsertEvent(db, stored[1]!, at);
    expect((await now())[1]).toBe("Bea: scheduled");
  });
});
