import { PageRenderer } from "../lib/browser";
import { createHttpClient, type HttpClient } from "../lib/http";
import { PHILLY_AEG_VENUES } from "../sources/philly-aeg";
import { RENDERED_VENUES } from "../sources/philly-rendered";
import { PHILLY_ROCKHOUSE_VENUES } from "../sources/philly-venues";
import { aegVenuesAdapter } from "./aeg-venues";
import { cityWinery } from "./city-winery";
import { colonialTheatre } from "./colonial-theatre";
import { freeLibrary } from "./free-library";
import { jsonLdVenuesAdapter, jsonldVenues } from "./jsonld-venues";
import { pennMuseum } from "./penn-museum";
import { philaCalendars } from "./phila-calendars";
import { renderedVenuesAdapter } from "./rendered-venues";
import { ticketmaster } from "./ticketmaster";
import type { SourceAdapter } from "./types";

/** Shared headless browser, opened only if a rendered-page source runs. Close it with `closeAdapters`. */
let renderer: PageRenderer | null = null;
let rendererHttp: HttpClient | null = null;
export function useHttpForRenderer(http: HttpClient) {
  rendererHttp = http;
}
const getRenderer = () => (renderer ??= new PageRenderer(rendererHttp ?? createHttpClient()));
export async function closeAdapters() {
  await renderer?.close();
  renderer = null;
}

/**
 * Registered adapters, keyed by source id. Eventbrite, DICE, Luma and Visit
 * Philadelphia are deliberately absent until there is a decision on their terms.
 * So is Ensemble Arts, whose terms forbid automated access (issue 105). If they agree, add
 * `renderedVenuesAdapter("ensemble-arts", ENSEMBLE_ARTS, getRenderer)` to the list.
 */
export const ADAPTERS: Record<string, SourceAdapter> = Object.fromEntries(
  [
    ticketmaster,
    philaCalendars,
    freeLibrary,
    jsonldVenues,
    aegVenuesAdapter("axs-venues", PHILLY_AEG_VENUES),
    jsonLdVenuesAdapter("etix-venues", PHILLY_ROCKHOUSE_VENUES),
    renderedVenuesAdapter("rendered-venues", RENDERED_VENUES, getRenderer),
    cityWinery,
    pennMuseum,
    colonialTheatre,
  ].map((a) => [a.sourceId, a]),
);
