import type { SourceAdapter } from "./types";

/**
 * Registered adapters, keyed by source id. The ingestion workstream adds
 * Ticketmaster, phila.gov iCal, Free Library RSS and JSON-LD venue adapters here.
 */
export const ADAPTERS: Record<string, SourceAdapter> = {};
