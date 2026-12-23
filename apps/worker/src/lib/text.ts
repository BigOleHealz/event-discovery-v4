import { decode } from "he";

/** HTML to plain text: drops tags, decodes entities, collapses whitespace. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, "\n");
  // Decode first so entity-encoded markup ("&lt;p&gt;") is stripped too.
  const decoded = decode(decode(withBreaks.replace(/<[^>]+>/g, " ")));
  return decoded
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ +([.,;:!?])/g, "$1")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/**
 * A short plain-text excerpt for the detail panel. The plan says to keep only a
 * short description, not the source's full text, so this cuts at a sentence or
 * word boundary near `max` characters.
 */
export function excerpt(text: string | undefined | null, max = 280): string | undefined {
  if (!text) return undefined;
  const plain = htmlToText(text).replace(/\n+/g, " ").trim();
  if (!plain) return undefined;
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const sentence = cut.lastIndexOf(". ");
  if (sentence > max * 0.5) return cut.slice(0, sentence + 1);
  const word = cut.lastIndexOf(" ");
  return `${cut.slice(0, word > 0 ? word : max).replace(/[\s,;:–-]+$/, "")}…`;
}

/** Plain text for a title: entities decoded, whitespace collapsed. */
export function cleanTitle(title: string): string {
  // Some CMSs leave PHP-style escaped quotes, e.g. Class of \'91.
  return htmlToText(title).replace(/\\(['"])/g, "$1").replace(/\s+/g, " ").trim();
}

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "of", "at", "in", "on", "with", "for", "to", "live", "presents", "tour",
  "featuring", "feat", "ft", "w", "plus", "special", "guest", "guests", "tickets", "show", "concert",
]);

/** Lower-case, accent-free, punctuation-free tokens without filler words. */
export function titleTokens(title: string): string[] {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t && !STOP_WORDS.has(t));
}

/** Canonical title string used in dedupe keys. */
export function normalizeTitle(title: string): string {
  return titleTokens(title).join(" ");
}

/** From "An evening with" and "Special event:". Not in STOP_WORDS, because event ids are built from those. */
const LEAD_INS = new Set(["evening", "event"]);

/**
 * How alike two event titles are, 0..1. Uses token overlap relative to the
 * shorter title, so "Khruangbin" matches "Khruangbin: A LA SALA Tour 2027"
 * while unrelated shows at the same venue and time do not. Spacing doesn't matter
 * ("T-Pain" and "TPain").
 */
export function titleSimilarity(a: string, b: string): number {
  const [ta, tb] = [a, b].map((t) => new Set(titleTokens(t).filter((w) => !LEAD_INS.has(w)))) as [Set<string>, Set<string>];
  if (!ta.size || !tb.size) return 0;
  const [short, long] = [[...ta].join(""), [...tb].join("")].sort((x, y) => x.length - y.length) as [string, string];
  if (short.length >= 5 && long.includes(short)) return 1;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

/** Absolute http(s) URL or undefined. Resolves relative URLs against `base`, and drops Google Calendar's redirect. */
export function cleanUrl(value: unknown, base?: string): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim().replace(/\\/g, "/"), base);
    if (/^(www\.)?google\.com$/.test(url.hostname) && url.pathname === "/url") {
      const target = cleanUrl(url.searchParams.get("q"));
      if (target) return target;
    }
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}
