import { freeLibrary } from "./free-library";
import { jsonldVenues } from "./jsonld-venues";
import { philaCalendars } from "./phila-calendars";
import { ticketmaster } from "./ticketmaster";
import type { SourceAdapter } from "./types";

/**
 * Registered adapters, keyed by source id. Eventbrite, DICE, Luma and Visit
 * Philadelphia are deliberately absent until there is a decision on their terms.
 */
export const ADAPTERS: Record<string, SourceAdapter> = Object.fromEntries(
  [ticketmaster, philaCalendars, freeLibrary, jsonldVenues].map((a) => [a.sourceId, a]),
);
