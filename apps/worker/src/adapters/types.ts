import type { NormalizedEvent } from "@event-discovery/db/types";

/** Row from the `sources` table handed to an adapter. */
export type SourceRow = {
  id: string;
  name: string;
  baseUrl: string | null;
  config: Record<string, unknown>;
};

/**
 * One adapter per source family (Ticketmaster API, JSON-LD venue pages, iCal, ...).
 * Adapters only fetch and normalise; geocoding, categorising, dedupe and upsert
 * happen in the shared pipeline.
 */
export interface SourceAdapter {
  /** Matches `sources.id`. */
  readonly sourceId: string;
  fetchEvents(source: SourceRow, signal: AbortSignal): AsyncIterable<NormalizedEvent>;
}
