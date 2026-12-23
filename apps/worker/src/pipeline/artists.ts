import { artistKey, MAX_ARTIST_NAME } from "@event-discovery/db";
import type { NormalizedEvent } from "@event-discovery/db/types";
import { cleanTitle } from "../lib/text";

/**
 * Who plays at an event, read from the names its source gives and, for music, from the title.
 * People are told "You like X" on the strength of this, so a missed name is better than a wrong one:
 * a tribute never counts as the artist it honours, and unclear titles stay whole and match nobody.
 */
export function artistsOf(e: Pick<NormalizedEvent, "title" | "performers"> & { categoryId: string }): string[] {
  if (!WITH_ARTISTS.has(e.categoryId)) return [];
  const title = parseActs(cleanTitle(e.title));
  const named = (e.performers ?? []).flatMap((p) => parseActs(cleanTitle(p)).names);
  const out = new Map<string, string>();
  for (const name of e.categoryId === "music" ? title.names : []) add(out, name);
  const honoured = title.honoured.map(artistKey);
  // Some sites give the honoured artist as the performer of a tribute.
  for (const name of named) if (!honoured.some((h) => h.includes(artistKey(name)))) add(out, name);
  return [...out.values()];
}

/** Not theatre, film or sports: the musical "Chicago" is not the band. */
const WITH_ARTISTS = new Set(["music", "comedy", "nightlife", "festivals-fairs"]);

function add(out: Map<string, string>, name: string) {
  const key = artistKey(name);
  if (key && name.length <= MAX_ARTIST_NAME && !NOT_AN_ARTIST.test(name) && !out.has(key)) out.set(key, name);
}

/** Placeholders, and kinds of event that are never an act's name. */
const NOT_AN_ARTIST =
  /^(organization|person|performinggroup|musicgroup|tb[ad]|more|many more|others|guests?|friends|support|(very )?special guests?|surprise guests?|dj|early show|late show)!*$|\b(karaoke|open mic|trivia|brunch|fundraiser|swap meet|awards|new year|present(s|ed by)?)\b|\btour( \d{4})?$/i;

/** Words that mean the act plays someone else's music. */
const TRIBUTE =
  /\btributes?\b|\bexperience\b|\bsalutes?\b|\bhomage\b|\bcover(s|ing)? (band|of)\b|\brelives?\b|\b(music|songs|hits|best|legacy) of\b|\bcelebrat(es?|ing|ion of) (?!\d)|\bremember(s|ing)\b|\bin the style of\b|\bas performed by\b|\bvs\.? /i;

/** Bands whose own name would otherwise be cut at a comma or an "&". */
const WHOLE = [
  "Earth, Wind & Fire", "Crosby, Stills & Nash", "Crosby, Stills, Nash & Young", "Emerson, Lake & Palmer",
  "Tyler, the Creator", "Blood, Sweat & Tears", "Peter, Paul and Mary",
].map(artistKey);

type Acts = { names: string[]; honoured: string[] };

function parseActs(text: string): Acts {
  const names: string[] = [];
  const honoured: string[] = [];
  const cleaned = text
    .replace(/\*\*.*$/, "")
    .replace(/^.*?\bpresents?\s*:\s+(?=\S)/i, "")
    .replace(/^(an? )?(very )?(special )?(intimate )?(evening|night|afternoon) (with|w\/)\s+/i, "");
  const support = /^(with|w\/|feat\.?|ft\.?|featuring)\s+/i;
  // Acts after "with" or "feat." play whatever the first part of the title is about.
  const bills = cleaned.replace(support, "").split(/[\s(]+(?:with\s|w\/|feat(?:\.|uring)?\s|ft\.?\s)\s*/i);
  bills.forEach((bill, i) => {
    const guests = i > 0 || support.test(cleaned);
    const parts = splitBill(bill, guests).map(parseAct);
    for (const p of parts) if (p.honoured) honoured.push(p.honoured);
    // In "A Tribute to Nirvana + Pearl Jam" the second name is honoured too.
    const unclear = parts.some((p) => p.honoured && !p.name);
    for (const p of parts) {
      if (!p.name) continue;
      if (unclear && !p.honoured) honoured.push(p.name);
      else names.push(...withMembers(p.name));
    }
  });
  return { names, honoured };
}

/** The acts on one bill. Commas only separate guests, because band names have them too. */
function splitBill(bill: string, guests: boolean): string[] {
  const parts = bill.split(/\s+(?:\+|\||\/\/?|•|~|x)\s+|\s*;\s*/i);
  if (!guests) return parts;
  return parts.flatMap((part) => {
    if (WHOLE.includes(artistKey(part))) return [part];
    const list = part.split(/\s*,\s*/);
    return list.length > 1 ? [...list.slice(0, -1), ...list.at(-1)!.split(/^(?:&|and)\s+|\s+(?:&|and)\s+/i)] : list;
  });
}

function parseAct(part: string): { name: string; honoured?: string } {
  // "Name: tour", "Name (tour)", "Name - tour", 'Name "tour"', "Name play someone's album"
  const cut = /\s*[:(["“]\s*|\s+[-–—]\s+|\s+(?:plays?|performs?|performing)\s+/i.exec(part);
  const head = cut && cut.index > 0 ? part.slice(0, cut.index) : part;
  const tail = cut && cut.index > 0 ? part.slice(cut.index + cut[0].length) : "";
  if (TRIBUTE.test(head)) return { name: "", honoured: part };
  const name = tidy(head);
  const plays = cut ? /\b(play|perform)/i.test(cut[0]) : false;
  if (plays || TRIBUTE.test(tail)) {
    // "Elton: The Elton John Experience" and "The Beatles: A Tribute" name the honoured artist first.
    const words = new Set(tail.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
    const repeated = (name.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).some((w) => words.has(w));
    const names = tail.replace(TRIBUTE, " ").replace(/\b(an?|the|to|by|live|band|show|night|ultimate|official)\b/gi, " ");
    if (repeated || !/[\p{L}\p{N}]/u.test(names) || /\btribute\s+(by|from)\b/i.test(tail)) return { name: "", honoured: part };
    // "Dead (MCR Tribute)": one word is too little to tell the cover band from another act.
    return { name: /\s/.test(name) ? name : "", honoured: tail };
  }
  return { name };
}

/** Drops what isn't part of the name: "Live at ...", "& Friends", "Album Release Show", age limits. */
function tidy(name: string): string {
  return name
    .replace(/\s+(live|unplugged)(\s+(at|in|from|on|and|&)\b.*)?!*$/i, "")
    .replace(/\s+(album|record|ep|single)\s+release\b.*$/i, "")
    .replace(/\s+(nye|new year'?s eve)\b.*$/i, "")
    .replace(/\s+(?:&|and)\s+(?:(his|her|their)\b.*|friends|more|special guests?|guests?)\W*$/i, "")
    .replace(/^((very )?special guests?:?|guests?:)\s+/i, "")
    .replace(/^(saxophonist|pianist|vocalist|guitarist|trumpeter|drummer|bassist|vibraphonist|trombonist|organist|violinist|singer)s?\s+/i, "")
    .replace(/^[\s"“”'‘,&+)\]-]+(?=[\p{L}\p{N}])|[\s"“”,&+()[\]–—-]+$/gu, "")
    .trim();
}

/**
 * "Freeway & Beanie Sigel" can be two acts or one duo, so the whole name is kept and each full name
 * is added. Single words are not: "Iron & Wine" is neither Iron nor Wine.
 */
function withMembers(name: string): string[] {
  if (WHOLE.includes(artistKey(name)) || name.includes(",")) return [name];
  const members = name.split(/\s+(?:&|and)\s+/i);
  if (members.length === 1) return [name];
  const full = members.map(tidy).filter((m) => m.split(/\s+/).filter((w) => !/^(the|a|an)$/i.test(w)).length > 1);
  return [name, ...full];
}
