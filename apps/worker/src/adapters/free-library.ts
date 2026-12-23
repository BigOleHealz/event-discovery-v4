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

const DEFAULTS: FreeLibraryConfig = {
  feeds: [
    "https://libwww.freelibrary.org/rss/eventsrss.cfm",
    // Author Events
    "https://libwww.freelibrary.org/rss/eventsrss.cfm?type=2",
  ],
};

export const freeLibrary: SourceAdapter = {
  sourceId: "free-library",
  async *fetchEvents(source, ctx) {
    const cfg = { ...DEFAULTS, ...(source.config as Partial<FreeLibraryConfig>) };
    const seen = new Set<string>();
    // Each feed holds only about ten events, so one that drops out was not necessarily removed.
    ctx.reportUnread();
    for (const feed of cfg.feeds) {
      const xml = await ctx.http.text(feed, { signal: ctx.signal });
      for (const e of parseFreeLibraryRss(xml)) {
        if (seen.has(e.externalId)) continue;
        seen.add(e.externalId);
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

    const title = cleanTitle(item.title).replace(/^\d{1,2}\/\d{1,2}\/\d{2,4}:\s*/, "");
    const dash = title.lastIndexOf(" - ");
    if (dash < 0) continue;
    const name = title.slice(0, dash).trim();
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
      venue: { name: branch, city: "Philadelphia", region: "PA" },
      imageUrl: cleanUrl(item.eventimage),
    });
  }
  return out;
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
 * Library programs are talks and classes unless the title says they are for kids,
 * exercise, film or music. Descriptions are too loose to use ("six children at home").
 */
export function freeLibraryCategory(title: string, description = ""): CategoryId {
  const t = title.toLowerCase();
  if (/\b(author|book talk|in conversation)\b/.test(t)) return "education-talks";
  if (/\b(storytime|story time|toddlers?|preschool|kids?|children'?s?|family|teens?|tweens?|lego|baby|babies|playgroup)\b/.test(t)) return "family";
  if (/\b(ages? \d|grades? k|for kids)\b/i.test(description.slice(0, 200))) return "family";
  if (/\b(yoga|tai chi|zumba|fitness|exercise|walk(ing)? club)\b/.test(t)) return "outdoors-fitness";
  if (/\b(film|movie|screening|cinema)\b/.test(t)) return "film";
  if (/\b(concert|music|jazz|choir|piano)\b/.test(t)) return "music";
  return "education-talks";
}

function localHour(d: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(d));
}
