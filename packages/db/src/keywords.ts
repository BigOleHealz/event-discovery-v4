import { categoryName } from "./categories";

/** The parts of an event that a keyword search reads. */
export type SearchableEvent = {
  title: string;
  venueName: string | null;
  description: string | null;
  categoryId: string;
};

/** Words that say nothing about an event, so "jazz at the Wilma" doesn't need an "at". */
const SKIPPED = new Set(["a", "an", "and", "at", "by", "for", "in", "near", "of", "on", "or", "the", "to", "with"]);

/** From this length a query word also matches longer words that start with it. */
const MIN_PREFIX = 3;

/** Lower-case words without accents or punctuation, with plurals and "theatre" folded together. */
export function toWords(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/[\p{M}'’‘`]/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).map((w) => {
    if (w === "theatre" || w === "theatres") return "theater";
    return w.length > 3 && w !== "news" ? w.replace(/(?<=[^s])s$/, "") : w;
  });
}

/** The words of a search that have to match. */
export function queryWords(query: string): string[] {
  const words = [...new Set(toWords(query))];
  const useful = words.filter((w) => !SKIPPED.has(w));
  return useful.length ? useful : words;
}

/** Spelling mistakes allowed in a word. Short words and numbers get none: too many others are one letter away. */
function allowedTypos(word: string): number {
  if (/\p{N}/u.test(word) || word.length < 5) return 0;
  return word.length < 8 ? 1 : 2;
}

/** Whether `a` becomes `b` with at most `max` letters added, dropped, changed or swapped with their neighbour. */
export function withinTypos(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1);
      row.push(cost);
    }
    if (Math.min(...row) > max) return false;
    before = previous;
    previous = row;
  }
  return previous[b.length]! <= max;
}

/**
 * The events that match every word of `query`. Title and venue matches come before events that
 * only match through their category or description; otherwise the given order is kept.
 *
 * A word matches in any form it is written. Close spellings count only for a word that no event
 * contains, so "house" doesn't bring in "horse".
 */
export function matchKeywords<T extends SearchableEvent>(events: readonly T[], query: string): T[] {
  const words = queryWords(query);
  if (!words.length) return [];

  const indexed = events.map((event) => ({
    event,
    names: new Set([...toWords(event.title), ...toWords(event.venueName ?? "")]),
    about: new Set([...toWords(categoryName(event.categoryId)), ...toWords(event.description ?? "")]),
  }));
  let vocabulary: Set<string> | undefined;

  const tests = words.map((word) => {
    const starts = (w: string) => w === word || (word.length >= MIN_PREFIX && w.startsWith(word));
    // Beginnings of words only count in names: in a description, "art" would find every "article".
    const asTyped = {
      name: (names: Set<string>) => names.has(word) || some(names, starts),
      about: (about: Set<string>) => about.has(word),
    };
    const typos = allowedTypos(word);
    if (!typos || indexed.some((e) => asTyped.name(e.names) || asTyped.about(e.about))) return asTyped;

    vocabulary ??= new Set(indexed.flatMap((e) => [...e.names, ...e.about]));
    const close = new Set([...vocabulary].filter((w) => withinTypos(word, w, typos)));
    const hasClose = (own: Set<string>) => some(own, (w) => close.has(w));
    return { name: hasClose, about: hasClose };
  });

  const byName: T[] = [];
  const byAbout: T[] = [];
  for (const { event, names, about } of indexed) {
    if (tests.every((t) => t.name(names))) byName.push(event);
    else if (tests.every((t) => t.name(names) || t.about(about))) byAbout.push(event);
  }
  return [...byName, ...byAbout];
}

function some(words: Set<string>, test: (word: string) => boolean): boolean {
  for (const w of words) if (test(w)) return true;
  return false;
}
