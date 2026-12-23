import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle, excerpt, htmlToText } from "../lib/text";
import { zonedTimeToUtc } from "../lib/time";
import { categoryAtVenue } from "../pipeline/categorize";
import { uniqueByPerformance } from "./jsonld-venues";
import type { SourceAdapter } from "./types";

const SOURCE_ID = "colonial-theatre";
const API = "https://thecolonialtheatre.com/wp-json/wp/v2";
const PAGE_SIZE = 100;
/** Films come back under their old post, some untouched for months, so they need to be read further back. */
const PAGES = { events: 1, films: 2 };
/** Last edited first: "Die Hard" gets a new date each December on a post from years ago. */
const listUrl = (type: "events" | "films", page: number) =>
  `${API}/${type}?per_page=${PAGE_SIZE}&page=${page}&orderby=modified&_fields=id,link,title,class_list,acf`;

const VENUE = { name: "The Colonial Theatre", address: "227 Bridge St", city: "Phoenixville", region: "PA", postalCode: "19460", lat: 40.1339, lng: -75.5172 };

/**
 * The Colonial's concerts, talks and films, from the public WordPress data its own calendar page
 * loads (checked 2026-12-23). Live events give their time as text. Films give only dates: their
 * times are in a ticketing feed that refuses crawlers, so they are stored with no time of day.
 */
export const colonialTheatre: SourceAdapter = {
  sourceId: SOURCE_ID,
  async *fetchEvents(_source, ctx) {
    // robots.txt asks for 30 seconds between requests, which is why this is three and not one per event.
    for (const type of ["events", "films"] as const) {
      const sourceUrl = `${API}/${type}`;
      const events: NormalizedEvent[] = [];
      for (let page = 1; page <= PAGES[type]; page++) {
        const posts = await ctx.http.json<ColonialPost[]>(listUrl(type, page), { signal: ctx.signal, respectRobots: true });
        const found = posts.flatMap((p) => eventsFromColonialPost(p, sourceUrl)).filter((e) => (e.endsAt ?? e.startsAt) >= ctx.now);
        events.push(...found);
        if (posts.length < PAGE_SIZE) break;
        // Dates this far back mean there may be more on the next page.
        if (page === PAGES[type] && found.length) ctx.reportUnread(sourceUrl);
      }
      ctx.log(`${events.length} upcoming ${type}`);
      yield* uniqueByPerformance(events);
    }
  },
};

export type ColonialPost = {
  id: number;
  link: string;
  title: { rendered: string };
  class_list?: string[];
  acf: {
    event_date_open?: string;
    event_date_close?: string;
    event_eventdates?: { event_eventdate: string }[] | null;
    /** Written by hand: "Saturday, March 13th | 8:00 PM", sometimes with the room. */
    event_manualdate?: string;
    event_pres_text?: string;
    event_about?: string;
    film_showdates?: { film_showdate: string }[] | null;
    film_virtual_check?: boolean;
    film_info_genre?: string;
    film_info_director?: string;
    film_info_runtime?: string;
  };
};

/** One post → one event per date. Exported for tests. */
export function eventsFromColonialPost(post: ColonialPost, sourceUrl: string): NormalizedEvent[] {
  const { acf } = post;
  if (acf.film_virtual_check) return [];
  const title = cleanTitle(htmlToText(post.title.rendered));
  const film = acf.film_showdates !== undefined;
  const base = {
    sourceId: SOURCE_ID,
    externalId: String(post.id),
    sourceUrl,
    url: post.link,
    title,
    venue: VENUE,
    status: "scheduled" as const,
    ...(film
      ? {
          categoryId: "film" as const,
          // Facts only: the site's film text is mostly quotes from reviews.
          description: excerpt(
            [
              acf.film_info_director && `Directed by ${acf.film_info_director}`,
              [acf.film_info_genre, acf.film_info_runtime].filter(Boolean).join(", "),
            ]
              .filter(Boolean)
              .join(". "),
          ),
        }
      : {
          categoryId: categoryOf(post.class_list ?? [], title),
          description: excerpt(htmlToText(acf.event_about ?? "") || acf.event_pres_text),
        }),
  };

  const listed = film ? (acf.film_showdates ?? []).map((d) => d.film_showdate) : (acf.event_eventdates ?? []).map((d) => d.event_eventdate);
  const dates = [...new Set(listed)].map(ymd).filter((d) => d !== null);
  if (dates.length) {
    // A time written for one date says nothing about the others.
    const time = dates.length === 1 ? timeIn(acf.event_manualdate) : null;
    return dates.map((d) => ({ ...base, ...(time ? { startsAt: zonedTimeToUtc(...d, ...time) } : allDay(d, d)) }));
  }
  const open = ymd(acf.event_date_open);
  const close = ymd(acf.event_date_close) ?? open;
  if (!open || !close) return [];
  const time = open.join() === close.join() ? timeIn(acf.event_manualdate) : null;
  return [{ ...base, ...(time ? { startsAt: zonedTimeToUtc(...open, ...time) } : allDay(open, close)) }];
}

type Day = [number, number, number];

/** Midnight means "no time given" everywhere in this app. The end keeps the event listed through its last day. */
function allDay(first: Day, last: Day) {
  return { startsAt: zonedTimeToUtc(...first), endsAt: zonedTimeToUtc(...last, 23, 59) };
}

/** "20270228" → [2027, 2, 28] */
function ymd(value: string | undefined): Day | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(value ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** The first clock time in the text: "8:00 PM", "8PM", "12pm - 2pm". */
function timeIn(text: string | undefined): [number, number] | null {
  const m = /(?<![\d:])(\d{1,2})(?::(\d{2}))?\s*([ap])m\b/i.exec(text ?? "");
  if (!m || Number(m[1]) > 12) return null;
  return [(Number(m[1]) % 12) + (m[3]!.toLowerCase() === "p" ? 12 : 0), Number(m[2] ?? 0)];
}

function categoryOf(classes: string[], title: string): CategoryId | undefined {
  if (classes.includes("event-type-live-music")) return "music";
  if (classes.includes("event-type-comedy-at-the-colonial")) return "comedy";
  if (classes.includes("event-type-blobfest")) return "festivals-fairs";
  if (classes.includes("event-type-deep-focus")) return "education-talks";
  if (classes.includes("event-type-colonial-events")) return "community";
  return categoryAtVenue({ defaultCategoryId: "arts-theatre" }, title);
}
