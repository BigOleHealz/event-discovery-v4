import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle, cleanUrl, excerpt, htmlToText, normalizeTitle } from "../lib/text";
import { zonedTimeToUtc } from "../lib/time";
import { categoryAtVenue } from "../pipeline/categorize";
import type { VenuePage } from "../sources/philly-venues";

/**
 * PhilaMOCA's home page lists every event as an "event" block with machine-readable dates and
 * times, so it needs neither a browser nor Claude (checked 2026-12-23: 43 public events).
 */
export function eventsFromPhilamoca(sourceId: string, html: string, venue: VenuePage): NormalizedEvent[] {
  const out: NormalizedEvent[] = [];
  const list = html.slice(html.indexOf("page__section--events"));
  for (const block of list.split(/(?=<(?:a|div)\s+class="event[ "])/).slice(1)) {
    const text = (part: string) =>
      htmlToText(new RegExp(`class="event__${part}"[^>]*>([\\s\\S]*?)</(?:span|p)>`).exec(block)?.[1] ?? "").replace(/\s+/g, " ");
    const title = cleanTitle(text("title"));
    const date = /<time class="event__date" datetime="(\d{4})-(\d{2})-(\d{2})"/.exec(block);
    // Doors come first and the show last. Private parties have a date but no time.
    const time = [...block.matchAll(/<time class="event__details-value" datetime="(\d{1,2}):(\d{2})"/g)].at(-1);
    if (!title || !date || !time) continue;

    const [label, support, about] = [text("label"), text("support"), text("description")];
    const tickets = htmlToText(/event__detail--tickets"[\s\S]*?event__detail-value">([\s\S]*?)<\/span>/.exec(block)?.[1] ?? "");
    const prices = [...tickets.matchAll(/\$(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    const opening = block.slice(0, block.indexOf(">"));
    const cancelled = /cancel/i.test(opening) || /\bcancell?ed\b/i.test(`${label} ${title} ${tickets}`);
    const postponed = /postpone/i.test(opening) || /\bpostponed\b/i.test(`${label} ${title} ${tickets}`);
    out.push({
      sourceId,
      // Regular nights share one link, so the date and title are the only stable id.
      externalId: `philamoca-${date[1]}-${date[2]}-${date[3]}-${normalizeTitle(title).replace(/ /g, "-") || title}`,
      sourceUrl: venue.url,
      url: cleanUrl(/href="([^"]+)"/.exec(opening)?.[1], venue.url) ?? venue.url,
      title,
      description: excerpt([label && (/presents$/i.test(label) ? `${label} ${title}` : label), support, about].filter(Boolean).join(". ")),
      performers: support ? [support] : undefined,
      categoryId: categoryOf(`${label} ${title} ${about}`, venue),
      startsAt: zonedTimeToUtc(Number(date[1]), Number(date[2]), Number(date[3]), Number(time[1]), Number(time[2])),
      venue: { name: venue.name, address: venue.address, city: "Philadelphia", region: "PA", lat: venue.lat, lng: venue.lng },
      imageUrl: cleanUrl(/<img[^>]+src="([^"]+)"/.exec(block)?.[1], venue.url),
      ...(prices.length ? { priceMin: Math.min(...prices), priceMax: Math.max(...prices), currency: "USD" } : {}),
      status: cancelled ? "cancelled" : postponed ? "postponed" : "scheduled",
    });
  }
  return out;
}

function categoryOf(text: string, venue: VenuePage) {
  // Old films carry their year: "ERASERHEAD (1977)".
  if (/\((?:19|20)\d\d\)|\b(films?|filmmakers?|movies?|cinema|screening|premiere|16mm|35mm|shorts)\b/i.test(text)) return "film" as const;
  if (/\bpoetry\b/i.test(text)) return "arts-theatre" as const;
  return categoryAtVenue(venue, text);
}
