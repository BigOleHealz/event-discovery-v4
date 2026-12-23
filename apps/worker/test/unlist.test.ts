import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Database, eq, inArray, schema, sql } from "@event-discovery/db";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { type AdapterContext, SourceSkipped } from "../src/adapters/types";
import type { HttpClient } from "../src/lib/http";
import { runSource, type SourceReport } from "../src/pipeline/run";
import { createVenueResolver } from "../src/pipeline/store";
import { hideUnlisted } from "../src/pipeline/unlist";

const DAY = 86_400_000;

/** Needs the PostGIS database with migrations applied. Uses its own sources, so it can't hide other tests' events. */
describe.skipIf(!process.env.DATABASE_URL)("hiding events that are no longer listed (database)", () => {
  const { events, eventSources, invites, rsvps, sources, user, venues } = schema;
  const tag = `u${Date.now().toString(36)}`;
  const A = `${tag}-a`;
  const B = `${tag}-b`;
  const now = new Date();
  const until = new Date(now.getTime() + 90 * DAY);
  const log = () => {};
  let db: Database;
  let n = 0;
  let hall: string;

  beforeAll(async () => {
    db = createDb();
    await db.insert(sources).values([A, B].map((id) => ({ id, name: id, kind: "jsonld" as const })));
  });
  beforeEach(() => {
    hall = `${tag} Hall ${++n}`;
  });
  afterAll(async () => {
    await db.delete(events).where(sql`${events.title} like ${`%${tag}%`}`);
    await db.delete(venues).where(sql`${venues.name} like ${`${tag}%`}`);
    await db.delete(sources).where(inArray(sources.id, [A, B]));
    await db.delete(user).where(eq(user.id, tag));
    await db.$client.end();
  });

  /** Each hall is about 1 km from the last, so shows from different tests never merge. */
  const show = (name: string, day: number, over: Partial<NormalizedEvent> = {}): NormalizedEvent => ({
    sourceId: A,
    externalId: `${hall}-${name}`,
    title: `${name} ${tag}`,
    categoryId: "music",
    startsAt: new Date(now.getTime() + day * DAY),
    sourceUrl: `https://${A}.test/events/${name}`,
    venue: { name: hall, address: `${n} Test St`, lat: 39.8 + n / 100, lng: -75.1 },
    ...over,
  });

  type Listing = NormalizedEvent[] | Error;
  const run = (sourceId: string, listing: Listing, unread: (string | undefined)[] = [], days = until) =>
    runSource(
      {
        sourceId,
        async *fetchEvents(_source, ctx: AdapterContext) {
          unread.forEach((url) => ctx.reportUnread(url));
          if (listing instanceof Error) throw listing;
          yield* listing.map((e) => ({ ...e, sourceId, externalId: e.externalId.replace(/^/, sourceId === B ? "b-" : "") }));
        },
      },
      { id: sourceId, name: sourceId, baseUrl: null, config: {} },
      {
        db, resolveVenue: createVenueResolver(db, undefined, log), dryRun: false,
        ctx: { signal: new AbortController().signal, http: {} as HttpClient, now, until: days, log },
      },
    );
  const hide = (...reports: SourceReport[]) => hideUnlisted(db, reports, { now, until, log });
  /** Pretend everything at this hall was last seen this many days ago. */
  const age = (days: number) =>
    db.execute(sql`update event_sources set last_seen_at = now() - make_interval(hours => ${Math.round(days * 24)})
      where event_id in (select e.id from events e join venues v on v.id = e.venue_id where v.name = ${hall})`);
  const statusOf = async (name: string) => {
    const rows = await db
      .select({ status: events.status })
      .from(events)
      .innerJoin(venues, eq(venues.id, events.venueId))
      .where(sql`${venues.name} = ${hall} and ${events.title} like ${`${name} %`}`);
    expect(rows).toHaveLength(1);
    return rows[0]!.status;
  };
  /** Three shows were listed; `days` later the middle one is gone. */
  const listThree = async (days = 4) => {
    const all = [show("Alpha", 10), show("Bravo", 20), show("Charlie", 30)] as const;
    await run(A, [...all]);
    await age(days);
    return all;
  };

  it("hides an event missing for more than 3 days, and reports it", async () => {
    const [alpha, , charlie] = await listThree();
    const report = await run(A, [alpha, charlie]);
    expect(await hide(report)).toBe(1);
    expect(report.unlisted).toBe(1);
    expect([await statusOf("Alpha"), await statusOf("Bravo"), await statusOf("Charlie")]).toEqual(["scheduled", "unlisted", "scheduled"]);
  });

  it("keeps an event missing for less, and hides nothing when two imports agree", async () => {
    const [alpha, bravo, charlie] = await listThree(2.5);
    expect(await hide(await run(A, [alpha, charlie]))).toBe(0);
    await age(4);
    expect(await hide(await run(A, [alpha, bravo, charlie]))).toBe(0);
    expect(await hide(await run(A, [alpha, bravo, charlie]))).toBe(0);
  });

  it.each<[string, Listing]>([
    ["failed", new Error("HTTP 500")],
    ["was skipped", new SourceSkipped("no key")],
    ["came back empty", []],
  ])("hides nothing when the source %s", async (_name, listing) => {
    await listThree();
    expect(await hide(await run(A, listing))).toBe(0);
  });

  it("hides nothing when a source fails after giving part of its list", async () => {
    const [alpha, , charlie] = await listThree();
    const report = await run(A, [alpha, charlie]);
    expect(await hide({ ...report, status: "error" })).toBe(0);
  });

  it("hides nothing at a venue that gave no events while the rest of its source worked", async () => {
    await listThree();
    const other = { name: `${tag} Other`, address: "9 Else St", lat: 39.7, lng: -75.2 };
    expect(await hide(await run(A, [show("Elsewhere", 40, { venue: other })]))).toBe(0);
  });

  it("keeps events from a page or source that was not fully read", async () => {
    const [alpha, , charlie] = await listThree();
    const page = `https://www.${A}.test/events/Bravo`;
    expect(await hide(await run(A, [alpha, charlie], [page]))).toBe(0);
    expect(await hide(await run(A, [alpha, charlie], [`https://${A}.test`]))).toBe(0);
    expect(await hide(await run(A, [alpha, charlie], [undefined]))).toBe(0);
    expect(await hide(await run(A, [alpha, charlie], ["https://another.test"]))).toBe(1);
  });

  it("keeps events a shortened list no longer reaches", async () => {
    const [alpha, bravo, charlie] = await listThree();
    expect(await hide(await run(A, [alpha, bravo]))).toBe(0); // the end is cut off
    await age(4);
    expect(await hide(await run(A, [charlie]))).toBe(0); // more missing than listed
  });

  it("keeps events beyond a shorter run", async () => {
    const [alpha] = await listThree();
    const soon = new Date(now.getTime() + 15 * DAY);
    const report = await run(A, [alpha], [], soon);
    expect(await hideUnlisted(db, [report], { now, until: soon, log })).toBe(0);
  });

  it("keeps an event it found but could not store", async () => {
    const [alpha, bravo, charlie] = await listThree();
    expect(await hide(await run(A, [alpha, { ...bravo, title: "" }, charlie]))).toBe(0);
  });

  it("keeps an event until every source has dropped it", async () => {
    const [alpha, bravo, charlie] = await listThree();
    await run(B, [alpha, bravo, charlie]);
    await age(4);
    const a = await run(A, [alpha, charlie]);
    expect(await hide(a)).toBe(0); // B was not part of this run
    expect(await hide(a, await run(B, new SourceSkipped("no key")))).toBe(0);
    expect(await hide(a, await run(B, [alpha, bravo, charlie]))).toBe(0);
    await age(4);
    expect(await hide(await run(A, [alpha, charlie]), await run(B, [alpha, charlie]))).toBe(1);
    expect(await statusOf("Bravo")).toBe("unlisted");
  });

  it("brings an event back when any of its sources lists it again", async () => {
    const [alpha, bravo, charlie] = await listThree();
    await run(B, [alpha, bravo, charlie]);
    await age(4);
    await hide(await run(A, [alpha, charlie]), await run(B, [alpha, charlie]));
    expect(await statusOf("Bravo")).toBe("unlisted");
    await run(B, [bravo]); // A was first, so B doesn't own the event
    expect(await statusOf("Bravo")).toBe("scheduled");

    await db.update(events).set({ status: "unlisted" }).where(eq(events.title, bravo.title));
    await run(A, [{ ...bravo, status: "cancelled" }]);
    expect(await statusOf("Bravo")).toBe("cancelled");
  });

  it("shows an event again when a listed one turns out to be the same", async () => {
    await listThree();
    await db.update(events).set({ status: "unlisted" }).where(sql`${events.title} = ${`Bravo ${tag}`} and ${events.venueId} in (select id from venues where name = ${hall})`);
    // B's copy starts out at another time, so it is stored apart; the corrected time shows they are one.
    await run(B, [show("Bravo", 22)]);
    await run(B, [show("Bravo", 20)]);
    expect(await statusOf("Bravo")).toBe("scheduled");
  });

  it("hides the old date of a show listed again under a new id", async () => {
    const [alpha, , charlie] = await listThree();
    const moved = show("Bravo", 25, { externalId: `${hall}-Bravo-moved` });
    expect(await hide(await run(A, [alpha, moved, charlie]))).toBe(1);
    const rows = await db.select({ status: events.status, startsAt: events.startsAt }).from(events)
      .innerJoin(venues, eq(venues.id, events.venueId)).where(sql`${venues.name} = ${hall} and ${events.title} like 'Bravo %'`);
    expect(rows.find((r) => r.status === "scheduled")?.startsAt).toEqual(moved.startsAt);
    expect(rows.map((r) => r.status).sort()).toEqual(["scheduled", "unlisted"]);
  });

  it("keeps the RSVPs and invites of a hidden event", async () => {
    const [alpha, bravo, charlie] = await listThree();
    const [link] = await db.select().from(eventSources).where(eq(eventSources.externalId, bravo.externalId));
    const eventId = link!.eventId;
    await db.insert(user).values({ id: tag, name: "Test", email: `${tag}@example.com` });
    await db.insert(rsvps).values({ userId: tag, eventId, status: "going" });
    await db.insert(invites).values({ token: tag, inviterId: tag, eventId, channel: "link" });
    expect(await hide(await run(A, [alpha, charlie]))).toBe(1);
    expect(await db.select().from(rsvps).where(eq(rsvps.eventId, eventId))).toHaveLength(1);
    expect(await db.select().from(invites).where(eq(invites.eventId, eventId))).toHaveLength(1);
  });
});
