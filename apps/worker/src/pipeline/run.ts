import { type Database, eq, schema } from "@event-discovery/db";
import type { CategoryId } from "@event-discovery/db/categories";
import { type NormalizedEvent, normalizedEventSchema } from "@event-discovery/db/types";
import type { AdapterContext, SourceAdapter, SourceRow } from "../adapters/types";
import { SourceSkipped } from "../adapters/types";
import { categorizeByRules, categorizeWithLlm } from "./categorize";
import { isClosure, tidyTitle } from "./listing";
import { type ResolvedVenue, upsertEvent, type VenueResolver } from "./store";
import { refreshUnchanged } from "./unchanged";
import { hideClosures } from "./unlist";

export type SourceReport = {
  sourceId: string;
  status: "ok" | "empty" | "skipped" | "error";
  message?: string;
  fetched: number;
  invalid: number;
  outOfWindow: number;
  noLocation: number;
  inserted: number;
  updated: number;
  merged: number;
  llmCategorized: number;
  /** Venues or feeds in this source that gave no events. */
  emptyVenues: string[];
  /** Events hidden because this source stopped listing them (see `hideUnlisted`), or now lists a closure instead. */
  unlisted: number;
  /** Ids this run found, including events it could not store. */
  seenIds: Set<string>;
  /** `sourceUrl` prefixes this run could not read in full; "" is the whole source. */
  unread: string[];
  /** Part of `ms` spent finding venues and writing to the database. */
  savingMs: number;
  ms: number;
};

export type RunOptions = {
  db: Database | null;
  ctx: Omit<AdapterContext, "reportVenue" | "reportUnread">;
  resolveVenue: VenueResolver | null;
  dryRun: boolean;
};

/** Fetch one source, normalise, categorise, place on the map and store. Never throws. */
export async function runSource(adapter: SourceAdapter, source: SourceRow, opts: RunOptions): Promise<SourceReport> {
  const started = Date.now();
  const report: SourceReport = {
    sourceId: source.id, status: "ok", fetched: 0, invalid: 0, outOfWindow: 0, noLocation: 0,
    inserted: 0, updated: 0, merged: 0, llmCategorized: 0, emptyVenues: [], unlisted: 0, seenIds: new Set(), unread: [], savingMs: 0, ms: 0,
  };
  const log = (m: string) => opts.ctx.log(`[${source.id}] ${m}`);
  const ctx: AdapterContext = {
    ...opts.ctx,
    log,
    reportVenue: (name, count) => {
      if (count === 0) report.emptyVenues.push(name);
    },
    reportUnread: (url = "") => void report.unread.push(url),
  };

  try {
    const batch: NormalizedEvent[] = [];
    const closures: string[] = [];
    for await (const item of adapter.fetchEvents(source, ctx)) {
      report.fetched++;
      const parsed = normalizedEventSchema.safeParse(item);
      if (!parsed.success) {
        report.invalid++;
        const id = (item as { externalId?: unknown }).externalId;
        if (typeof id === "string") report.seenIds.add(id);
        else report.unread.push("");
        if (report.invalid <= 3) log(`invalid event "${String((item as { title?: unknown }).title)}": ${parsed.error.issues[0]?.message}`);
        continue;
      }
      const e = parsed.data;
      if (isClosure(e.title)) {
        closures.push(e.externalId);
        continue;
      }
      e.title = tidyTitle(e.title, e.venue.name);
      // Keep events that are still running or start within the window.
      if ((e.endsAt ?? e.startsAt) < ctx.now || e.startsAt > ctx.until) {
        report.outOfWindow++;
        continue;
      }
      report.seenIds.add(e.externalId);
      batch.push(e);
    }

    if (closures.length) {
      log(`left out ${closures.length} listings that only say the venue is closed or privately booked`);
      if (opts.db && !opts.dryRun) report.unlisted += await hideClosures(opts.db, source.id, closures, ctx.now);
    }

    // Categories: adapter's own, then keyword rules, then Claude for the rest, then "other".
    const categorized = batch.map((e) => ({ ...e, categoryId: e.categoryId ?? categorizeByRules(e.title, e.description) }));
    const unknown = categorized.filter((e) => !e.categoryId);
    const llm = await categorizeWithLlm(
      unknown.map((e) => ({ key: e.externalId, title: e.title, description: e.description, venueName: e.venue.name })),
      log,
    );
    report.llmCategorized = llm.size;
    const ready = categorized.map((e) => ({ ...e, categoryId: (e.categoryId ?? llm.get(e.externalId) ?? "other") as CategoryId }));

    // In order of time, so an early show is matched before the late one (see pickMatch).
    ready.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    const liveIds = new Set(ready.map((e) => e.externalId));
    const saving = Date.now();
    const placed: { e: (typeof ready)[number]; venue: ResolvedVenue }[] = [];
    for (const e of ready) {
      if (opts.dryRun || !opts.db || !opts.resolveVenue) {
        log(`${e.startsAt.toISOString()} ${e.categoryId.padEnd(16)} ${e.title} @ ${e.venue.name}`);
        continue;
      }
      const venue = await opts.resolveVenue(e.venue);
      if (!venue) {
        report.noLocation++;
        continue;
      }
      placed.push({ e, venue });
    }
    if (opts.db && placed.length) {
      // Most listings are the same every day. Only the others need the queries of a full upsert.
      const unchanged = await refreshUnchanged(opts.db, source.id, placed);
      report.updated += unchanged.size;
      for (const { e, venue } of placed) {
        if (!unchanged.has(e.externalId)) report[await upsertEvent(opts.db, e, venue, liveIds)]++;
      }
      report.savingMs = Date.now() - saving;
      log(`saved ${placed.length} events in ${Math.round(report.savingMs / 1000)} s, ${unchanged.size} of them unchanged`);
    }

    if (batch.length === 0) {
      report.status = "empty";
      report.message = "source returned no upcoming events";
    }
  } catch (err) {
    if (err instanceof SourceSkipped) {
      report.status = "skipped";
      report.message = err.message;
    } else {
      report.status = "error";
      report.message = (err as Error).message;
      log(`failed: ${(err as Error).stack ?? err}`);
    }
  }

  report.ms = Date.now() - started;
  if (opts.db && !opts.dryRun) {
    const stored = report.inserted + report.updated + report.merged;
    await opts.db
      .update(schema.sources)
      .set({
        lastRunAt: new Date(),
        lastStatus: report.message ? `${report.status}: ${report.message}`.slice(0, 500) : report.status,
        lastEventCount: report.status === "skipped" ? null : stored,
      })
      .where(eq(schema.sources.id, source.id));
  }
  return report;
}
