import { and, type Database, eq, gt, inArray, lte, schema, sql } from "@event-discovery/db";
import type { SourceReport } from "./run";

const { events, eventSources } = schema;

/** A source must have missed an event for this long, so one odd run hides nothing. */
const MISSING_MS = 3 * 86_400_000;

type Coverage = Pick<SourceReport, "sourceId" | "status" | "seenIds" | "unread" | "unlisted">;
type Link = { sourceId: string; externalId: string; sourceUrl: string | null; lastSeenAt: Date };
type StoredEvent = { id: string; venueId: string | null; startsAt: Date; status: string; links: Link[] };
/** What one source showed at one venue this run. */
type VenueListing = { seen: number; missing: number; lastStart: number };

/** "https://www.x.org/a" and "http://x.org/a" are the same page. */
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, "");

/**
 * Hide upcoming events that every one of their sources has stopped listing. Run it once, after all
 * sources: an event is hidden only if this run read each source it came from and none still had it.
 * A source that failed, was skipped, switched off or not part of this run therefore keeps its events,
 * as does the part of a source reported through `reportUnread`.
 *
 * Lists can also be cut short without a sign of it. So a source only counts as having dropped an event
 * when it listed something as late or later at the same venue, and at least as many events there as are
 * missing. Hidden events come back through `upsertEvent` when a source lists them again.
 */
export async function hideUnlisted(
  db: Database,
  reports: Coverage[],
  { now, until, log }: { now: Date; until: Date; log: (m: string) => void },
): Promise<number> {
  const bySource = new Map(reports.filter((r) => r.status === "ok").map((r) => [r.sourceId, r]));
  if (!bySource.size) return 0;

  const rows = await db
    .select({
      id: events.id,
      venueId: events.venueId,
      startsAt: events.startsAt,
      status: events.status,
      sourceId: eventSources.sourceId,
      externalId: eventSources.externalId,
      sourceUrl: eventSources.sourceUrl,
      lastSeenAt: eventSources.lastSeenAt,
    })
    .from(events)
    .innerJoin(eventSources, eq(eventSources.eventId, events.id))
    .where(and(gt(events.startsAt, now), lte(events.startsAt, until)));

  const stored = new Map<string, StoredEvent>();
  for (const { id, venueId, startsAt, status, ...link } of rows) {
    const event = stored.get(id) ?? { id, venueId, startsAt, status, links: [] };
    event.links.push(link);
    stored.set(id, event);
  }

  const listings = new Map<string, VenueListing>();
  const listingKey = (sourceId: string, venueId: string) => `${sourceId}|${venueId}`;
  for (const event of stored.values()) {
    if (!event.venueId) continue;
    // By event, not by link: a source can change an event's id and leave its old link behind.
    for (const sourceId of new Set(event.links.map((l) => l.sourceId))) {
      const report = bySource.get(sourceId);
      if (!report) continue;
      const key = listingKey(sourceId, event.venueId);
      const listing = listings.get(key) ?? { seen: 0, missing: 0, lastStart: 0 };
      if (event.links.some((l) => l.sourceId === sourceId && report.seenIds.has(l.externalId))) {
        listing.seen++;
        listing.lastStart = Math.max(listing.lastStart, event.startsAt.getTime());
      } else if (event.status === "scheduled") listing.missing++;
      listings.set(key, listing);
    }
  }

  const dropped = (event: StoredEvent, link: Link): boolean => {
    const report = bySource.get(link.sourceId);
    const listing = event.venueId ? listings.get(listingKey(link.sourceId, event.venueId)) : undefined;
    if (!report || !listing) return false;
    if (report.seenIds.has(link.externalId) || now.getTime() - link.lastSeenAt.getTime() <= MISSING_MS) return false;
    if (report.unread.some((url) => !link.sourceUrl || bare(link.sourceUrl).startsWith(bare(url)))) return false;
    return listing.lastStart >= event.startsAt.getTime() && listing.seen >= listing.missing;
  };

  // Cancelled and postponed events are off the map already, and say more than "unlisted" would.
  const gone = [...stored.values()].filter((e) => e.status === "scheduled" && e.links.every((l) => dropped(e, l)));
  if (!gone.length) return 0;

  await db
    .update(events)
    .set({ status: "unlisted" })
    .where(and(inArray(events.id, gone.map((e) => e.id)), eq(events.status, "scheduled")));
  for (const event of gone) {
    for (const sourceId of new Set(event.links.map((l) => l.sourceId))) bySource.get(sourceId)!.unlisted++;
  }
  log(`Hid ${gone.length} events that are no longer listed.`);
  return gone.length;
}

/**
 * Hide upcoming shows whose listing now says the venue is closed or privately booked. That is the source's own
 * word, so unlike an event that is only missing, this needs no wait. A show with any other listing stays.
 */
export async function hideClosures(db: Database, sourceId: string, externalIds: string[], now: Date): Promise<number> {
  const hidden = await db
    .update(events)
    .set({ status: "unlisted" })
    .where(
      and(
        eq(events.status, "scheduled"),
        gt(events.startsAt, now),
        sql`${events.id} in (
          select s.event_id from ${eventSources} s group by s.event_id
          having bool_and(s.source_id = ${sourceId} and s.external_id = any(${sql.param(externalIds)}::text[]))
        )`,
      ),
    )
    .returning({ id: events.id });
  return hidden.length;
}
