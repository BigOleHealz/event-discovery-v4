import { createDb, eq, schema } from "@event-discovery/db";
import { parseArgs } from "node:util";
import { ADAPTERS, closeAdapters, useHttpForRenderer } from "./adapters";
import { createHttpClient } from "./lib/http";
import { googleGeocoder, limitGeocoder } from "./pipeline/geocode";
import { runSource, type SourceReport } from "./pipeline/run";
import { createVenueResolver, regeocodeVenues } from "./pipeline/store";
import { hideUnlisted } from "./pipeline/unlist";

/**
 * Ingestion entry point, run on a schedule (.github/workflows/import.yml), never on Vercel.
 *
 *   pnpm worker                      every enabled source with an adapter
 *   pnpm worker --source ticketmaster
 *   pnpm worker --dry-run            fetch and print, write nothing
 *   pnpm worker --days 30            how far ahead to ingest (default 90)
 *   pnpm worker --regeocode-venues   re-geocode every venue with an address and move those that are off
 *
 * Exits non-zero when a source fails or returns nothing, or when there is nothing to
 * run, so the workflow's failure alert doubles as the "source went quiet" health check.
 */
const { values: args } = parseArgs({
  options: {
    source: { type: "string", multiple: true },
    "dry-run": { type: "boolean", default: false },
    days: { type: "string", default: "90" },
    "regeocode-venues": { type: "boolean", default: false },
  },
});

const db = createDb();
const http = createHttpClient({
  minIntervalMs: 1000,
  hostIntervalMs: { "app.ticketmaster.com": 250, "maps.googleapis.com": 50 },
});
useHttpForRenderer(http);
const now = new Date();
const until = new Date(now.getTime() + Number(args.days) * 86_400_000);
const controller = new AbortController();
process.once("SIGTERM", () => controller.abort(new Error("SIGTERM")));
process.once("SIGINT", () => controller.abort(new Error("SIGINT")));

/** Google Cloud allows 300 lookups a day, shared with the website's place search. Leave it some. */
const MAX_GEOCODES = Number(process.env.GEOCODE_MAX_PER_RUN || 200);

const log = (m: string) => console.log(m);
const geocoder = googleGeocoder(http);
if (!geocoder) log("GOOGLE_GEOCODING_API_KEY is not set: events at venues without coordinates will be skipped.");
if (!process.env.ANTHROPIC_API_KEY) log("ANTHROPIC_API_KEY is not set: events the keyword rules can't place go in \"other\".");

if (args["regeocode-venues"]) {
  if (!geocoder) throw new Error("--regeocode-venues needs GOOGLE_GEOCODING_API_KEY");
  log(`Moved ${await regeocodeVenues(db, geocoder, log)} venues.`);
  await db.$client.end();
  process.exit(0);
}

const rows = await db.select().from(schema.sources).where(eq(schema.sources.enabled, true));
const selected = rows.filter((s) => ADAPTERS[s.id] && (!args.source?.length || args.source.includes(s.id)));
if (args.source?.length && selected.length !== args.source.length) {
  const missing = args.source.filter((id) => !selected.some((s) => s.id === id));
  log(`Unknown, disabled or adapter-less source(s): ${missing.join(", ")}`);
}

if (!selected.length) log("No source to import. Is the sources table filled (pnpm db:seed)?");

const limited = geocoder && limitGeocoder(geocoder, MAX_GEOCODES);
const resolveVenue = createVenueResolver(db, limited?.geocode, log);
const reports: SourceReport[] = [];
for (const source of selected) {
  log(`→ ${source.id}`);
  reports.push(
    await runSource(ADAPTERS[source.id]!, source, {
      db,
      resolveVenue,
      dryRun: args["dry-run"],
      ctx: { signal: controller.signal, http, now, until, log },
    }),
  );
}

let hideFailed = false;
if (!args["dry-run"]) {
  try {
    await hideUnlisted(db, reports, { now, until, log });
  } catch (err) {
    hideFailed = true;
    log(`Hiding events that are no longer listed failed: ${(err as Error).message}`);
  }
}

console.table(
  reports.map((r) => ({
    source: r.sourceId,
    status: r.status,
    fetched: r.fetched,
    new: r.inserted,
    updated: r.updated,
    merged: r.merged,
    unlisted: r.unlisted,
    "not upcoming": r.outOfWindow,
    "no location": r.noLocation,
    invalid: r.invalid,
    "llm cat.": r.llmCategorized,
    "venues with 0": r.emptyVenues.join(", "),
    seconds: Math.round(r.ms / 100) / 10,
    saving: Math.round(r.savingMs / 100) / 10,
    note: r.message ?? "",
  })),
);

const stopped = limited?.stopped();
if (limited) log(`Geocoding: ${limited.used()} lookups.`);
if (stopped) log(`Geocoding stopped early: ${stopped.message}. Events at venues not placed yet wait for the next run.`);

await closeAdapters();
await db.$client.end();
// A used-up lookup limit sorts itself out tomorrow; a refused key doesn't.
const failed = !selected.length || hideFailed || stopped?.reason === "refused" || reports.some((r) => r.status === "error" || r.status === "empty");
process.exitCode = failed ? 1 : 0;
