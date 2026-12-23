import { titleSimilarity, titleTokens } from "../lib/text";
import { hasUnknownTime } from "../lib/time";

/**
 * When are two listings the same event? Same place, same time and a similar title, from sources
 * that don't list them as two. Titles alone can't decide: Chris' Jazz Cafe has many shows named
 * "Saxophonist <name> & His Quartet", which also rules out comparing by meaning (embeddings).
 */

/** Sources put a venue's pin in slightly different spots. */
export const SAME_PLACE_METERS = 250;
/** Some pins are far off, so further away the venue's name has to match too. */
export const NEARBY_METERS = 2000;
/**
 * Covers one source giving the doors time and another the show time. Keep it under 90: that is the
 * shortest gap between the early and late show of one act in the listings we import (Dec 2026).
 */
export const MATCH_MINUTES = 60;
const MATCH_TITLE = 0.6;
/** With two similar shows in the window (an early and a late one), only a start this close decides. */
const CLEAR_MINUTES = 15;

export type Listing = { title: string; startsAt: Date; venueName: string | null };
export type Candidate = Listing & { id: string; meters: number };

/** "The Fillmore Philadelphia" and "Fillmore" are the same name. */
const venueKey = (name: string | null) =>
  titleTokens(name ?? "")
    .filter((t) => !["philadelphia", "philly", "phila"].includes(t))
    .join(" ");

/** The candidate that is the same event as `e`, if any. Candidates are already limited to the same time. */
export function pickMatch(e: Listing, candidates: Candidate[]): string | undefined {
  const place = venueKey(e.venueName);
  const scored = candidates
    .filter((c) => c.meters <= SAME_PLACE_METERS || (place !== "" && place === venueKey(c.venueName)))
    .map((c) => ({
      id: c.id,
      similarity: titleSimilarity(e.title, c.title),
      minutesOff: Math.abs(c.startsAt.getTime() - e.startsAt.getTime()) / 60_000,
      timed: !hasUnknownTime(c.startsAt) && !hasUnknownTime(e.startsAt),
    }))
    .filter((c) => c.similarity >= MATCH_TITLE);

  // An exact start also covers two listings that both know only the date.
  const timed = scored.filter((c) => c.timed || c.minutesOff === 0);
  const pool = timed.length ? timed : scored;
  if (pool.length === 1) return pool[0]!.id;
  // Better a duplicate than the wrong showing. The next import tries again, and by then the other
  // showing is usually linked to this source and no longer a candidate.
  const clear = timed.filter((c) => c.minutesOff <= CLEAR_MINUTES);
  return clear.sort((a, b) => a.minutesOff - b.minutesOff || b.similarity - a.similarity)[0]?.id;
}
