import type { CategoryId } from "@event-discovery/db/categories";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { XMLParser } from "fast-xml-parser";
import { cleanTitle, cleanUrl, excerpt, htmlToText } from "../lib/text";
import { parseUsDateTime } from "../lib/time";
import type { SourceAdapter } from "./types";

export type FreeLibraryConfig = {
  /** RSS feeds to read; duplicates across feeds are merged by event id. */
  feeds: string[];
};

const FEED_URL = "https://libwww.freelibrary.org/rss/eventsrss.cfm";

/**
 * Library codes from the form at /rss/rssmenu.cfm, which builds a feed per library (read 2026-12-23).
 * A code the library retires gives an empty feed, not an error.
 */
const BRANCHES = [
  "AND", "COB", "BHR", "BUS", "CBM", "DUR", "SWK", "CHH", "OGN", "WOL", "ESW", "FAL", "FSH", "FOX", "FRK", "FFB", "GRO", "HAD",
  "HAV", "HOL", "IND", "NWR", "KDR", "KEN", "KNG", "LWN", "LBH", "LEH", "LOG", "LOV", "WPR", "MPS", "NIC", "NER", "OAK", "OVP",
  "CEN", "PAC", "PCI", "QMB", "RGR", "RIC", "ROX", "SPB", "TAC", "PAS", "TOR", "WAD", "WAL", "WEL", "WHT", "WID", "WYN", "WYO",
];
/** Parkway Central fills its ten places in two days, so its cooking and children's rooms are read on their own. */
const CENTRAL_DEPARTMENTS = ["CUL", "CCD"];
/** The kinds people travel for. These reach months ahead, where a busy library's own feed stops within days. */
const TYPES = ["Film Screening", "Live Performances", "Speakers and Lectures"];

const DEFAULTS: FreeLibraryConfig = {
  feeds: [
    FEED_URL,
    // Author Events
    `${FEED_URL}?type=2`,
    ...TYPES.map((type) => `${FEED_URL}?${new URLSearchParams({ type })}`),
    ...BRANCHES.map((location) => `${FEED_URL}?${new URLSearchParams({ location })}`),
    ...CENTRAL_DEPARTMENTS.map((department) => `${FEED_URL}?${new URLSearchParams({ location: "CEN", department })}`),
  ],
};

/** After this many failed feeds in a row the site is down or refusing us, so stop asking. */
const MAX_FAILURES = 3;

export const freeLibrary: SourceAdapter = {
  sourceId: "free-library",
  async *fetchEvents(source, ctx) {
    const cfg = { ...DEFAULTS, ...(source.config as Partial<FreeLibraryConfig>) };
    const seen = new Set<string>();
    // Each feed holds only about ten events, so one that drops out was not necessarily removed.
    ctx.reportUnread();
    let failures = 0;
    for (const feed of cfg.feeds) {
      let xml: string;
      try {
        xml = await ctx.http.text(feed, { signal: ctx.signal, timeoutMs: 15_000 });
        failures = 0;
      } catch (err) {
        if (ctx.signal.aborted) throw err;
        ctx.log(`${feed}: ${(err as Error).message}`);
        if (++failures < MAX_FAILURES) continue;
        // Keep what was read. With nothing read, the source has failed.
        if (!seen.size) throw err;
        ctx.reportVenue("library feeds after an outage", 0);
        break;
      }
      for (const e of parseFreeLibraryRss(xml)) {
        // The library sometimes enters one event twice, with two ids.
        const key = `${e.venue.name}|${e.startsAt.getTime()}|${e.title}`;
        if (seen.has(e.externalId) || seen.has(key)) continue;
        seen.add(e.externalId).add(key);
        yield e;
      }
    }
  },
};

type RssItem = {
  title?: string;
  description?: string;
  link?: string;
  guid?: string | { "#text"?: string };
  startdate?: string;
  starttime?: string;
  eventimage?: string;
};

const xml = new XMLParser({ ignoreAttributes: false, processEntities: true, parseTagValue: false, trimValues: true });

/**
 * Items look like:
 *   <title>12/19/26: Chair Yoga with Lindsey - South Philadelphia Library</title>
 *   <startdate>12/19/26</startdate><starttime>10:00 A.M.</starttime>
 * The branch is only in the title, after the last " - ".
 */
export function parseFreeLibraryRss(text: string): NormalizedEvent[] {
  const doc = xml.parse(restoreEntities(text)) as { rss?: { channel?: { item?: RssItem | RssItem[] } } };
  const raw = doc.rss?.channel?.item;
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: NormalizedEvent[] = [];

  for (const item of items) {
    const link = cleanUrl(item.link) ?? cleanUrl(typeof item.guid === "string" ? item.guid : item.guid?.["#text"]);
    const id = link ? /\/event\/(\d+)/.exec(link)?.[1] : undefined;
    if (!item.title || !item.startdate || !id) continue;

    const title = cleanTitle(restoreAmpersand(item.title)).replace(/^\d{1,2}\/\d{1,2}\/\d{2,4}:\s*/, "");
    const dash = title.lastIndexOf(" - ");
    if (dash < 0) continue;
    const listed = title.slice(0, dash).trim();
    const cancelled = CANCELLED.test(listed);
    const { name, elsewhere } = splitPlace(listed.replace(CANCELLED, ""));
    if (NOT_AN_EVENT.test(name)) continue;
    const branch = title.slice(dash + 3).trim();
    const startsAt = parseUsDateTime(item.startdate, item.starttime);
    if (!name || !branch || !startsAt) continue;
    // Branches are closed overnight; times like "1:00 A.M." are placeholders for "time not set".
    if (localHour(startsAt) < 6) continue;

    const description = item.description ? stripTrailer(htmlToText(item.description), branch) : undefined;
    out.push({
      sourceId: "free-library",
      externalId: id,
      sourceUrl: link,
      url: link,
      title: name,
      description: excerpt(description),
      categoryId: freeLibraryCategory(name, description ?? ""),
      startsAt,
      venue: { name: elsewhere ?? branch, city: "Philadelphia", region: "PA" },
      imageUrl: cleanUrl(item.eventimage),
      status: cancelled ? "cancelled" : "scheduled",
    });
  }
  return out;
}

/** "**CANCELLED** - Sew What?!" and "CANCELED---Chair Yoga" */
const CANCELLED = /^\W*cancell?ed\W+/i;

/** Desk services, private sessions and online-only programs. Nobody goes out for these. */
const NOT_AN_EVENT =
  /social (work|service)|careerlink|laundry|placement test|resource table|constituent services|closed session|digital navigators?|digital deput|e-?gadget help|grab (&|and) go|action center pop up|community resources|discord|\bvirtual\b/i;

/** "Kids Can Cook!: at Martin Luther King Recreation Center" is not at the library that lists it. */
function splitPlace(title: string): { name: string; elsewhere?: string } {
  const m = /^(.+?):? at (?:the )?([A-Z][^:]* (?:Recreation Center|Rec Center|Playground|Park))$/.exec(title);
  return m ? { name: m[1]!, elsewhere: m[2] } : { name: title };
}

/** Titles lose their "&" and keep the spaces around it: "Storytime  Playgroup". */
function restoreAmpersand(title: string) {
  return title.replace(/(?<=[\p{L}\d!)])  (?=[\p{L}\d])/gu, " & ");
}

/** The library's feed loses the "&" of some entities, as in "Go#39;s". */
function restoreEntities(text: string) {
  return text.replace(/(?<=\p{L})#(\d{2,4});/gu, "&#$1;");
}

/** Descriptions end with "<date> <time> - <branch>"; drop that repeat. */
function stripTrailer(text: string, branch: string) {
  const escaped = branch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const trailer = new RegExp(`\\s*\\d{1,2}/\\d{1,2}/\\d{2,4},?\\s+\\d{1,2}:\\d{2}\\s*[AP]\\.?\\s*M\\.?\\s*-\\s*${escaped}\\s*$`, "i");
  return text.replace(trailer, "").trim();
}

/**
 * Library programs are talks and classes unless the title says they are for kids, food, crafts,
 * games, exercise, film or music. Descriptions are too loose to use ("six children at home").
 */
export function freeLibraryCategory(title: string, description = ""): CategoryId {
  const t = title.toLowerCase();
  if (/\b(author|book talk|in conversation)\b/.test(t)) return "education-talks";
  if (/\b(films?|movies?|screening|cinema|cartoons?)\b/.test(t)) return "film";
  if (!/\badults?\b/.test(t)) {
    if (/\b(story ?times?|toddlers?|preschool(ers?)?|kids?|child(ren)?('?s)?|family|families|teens?|tweens?|lego|baby|babies|infants?|play ?(group|time)|playland|homeschool\w*|leap|noon year'?s|countdown to noon|(build(ers?|ing| it)|construction) (club|class)|claymobile|steam)\b/.test(t)) return "family";
    if (/\b(ages? \d|grades? k|for kids)\b/i.test(description.slice(0, 200))) return "family";
  }
  if (/\b(yoga|yogis|tai chi|zumba|fitness|exercise|strength training|tango|walk(ing)? (club|wednesdays))\b/.test(t)) return "outdoors-fitness";
  if (/\b(cook(ing)?|culinary|edible|recipes?|food|mocktails?)\b/.test(t)) return "food-drink";
  if (/\b(concert|music|musicians|jazz|choir|piano|drumming)\b/.test(t)) return "music";
  if (/\b(open mic|talent show|musical|poetry|art club|gallery)\b/.test(t)) return "arts-theatre";
  if (/\b(chess|mah[- ]?jong+|games?|gaming|nintendo|gathering|ttrpgs?|puzzl\w*|crossword|journaling|collage|trading cards|knit\w*|crochet|craft\w*|sew\w*|stitch\w*|fiber|swap|celebration|friends of|manga|anime)\b/.test(t)) return "community";
  return "education-talks";
}

function localHour(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(d));
}
