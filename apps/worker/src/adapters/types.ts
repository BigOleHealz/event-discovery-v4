import type { NormalizedEvent } from "@event-discovery/db/types";
import type { HttpClient } from "../lib/http";

/** Row from the `sources` table handed to an adapter. */
export type SourceRow = {
  id: string;
  name: string;
  baseUrl: string | null;
  config: Record<string, unknown>;
};

export type AdapterContext = {
  signal: AbortSignal;
  http: HttpClient;
  /** Start of the ingestion window. */
  now: Date;
  /** End of the ingestion window; adapters may stop early once past it. */
  until: Date;
  log: (message: string) => void;
  /** Report how many events one venue or feed gave, so a broken one shows up when its source still works. */
  reportVenue: (name: string, count: number) => void;
  /**
   * Report that part of the source could not be read, so events missing from this run are not taken
   * for removed ones. Covers events whose `sourceUrl` starts with `url`; without it, the whole source.
   */
  reportUnread: (url?: string) => void;
};

/**
 * One adapter per source family (Ticketmaster API, JSON-LD venue pages, iCal, ...).
 * Adapters only fetch and normalise; categorising, geocoding, dedupe and upsert
 * happen in the shared pipeline.
 */
export interface SourceAdapter {
  /** Matches `sources.id`. */
  readonly sourceId: string;
  fetchEvents(source: SourceRow, ctx: AdapterContext): AsyncIterable<NormalizedEvent>;
}

/** Thrown when a source can't run for a known, non-alarming reason (e.g. no API key yet). */
export class SourceSkipped extends Error {}
