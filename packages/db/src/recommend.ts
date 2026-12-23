import { categoryName } from "./categories";
import { KM_PER_MILE, type MapEvent, type RecommendedEvent } from "./types";

/**
 * "For you" ranking. Plain weighted scoring, no ML: an event scores on how well
 * its category matches the user's interests, how close it is and how soon it
 * starts. Events by an artist the user likes come before all others. Events in
 * categories with no interest signal are left out unless such an artist plays.
 *
 * Pure so it can be unit-tested; `recommendEvents` in queries.ts feeds it.
 */

/** What we know about one user's taste. */
export type InterestSignals = {
  /** Categories the user picked explicitly. */
  picked: readonly string[];
  /** Past RSVPs per category. Upcoming and past both count. */
  rsvps: readonly { categoryId: string; going: number; interested: number }[];
  /** Names of the artists the user likes, oldest first. */
  artists: readonly string[];
};

export const RECOMMEND_WEIGHTS = {
  interest: 0.6,
  distance: 0.25,
  soon: 0.15,
} as const;

/** Affinity a picked category gets on its own, before any RSVP history. */
const PICKED_AFFINITY = 0.8;
/** RSVP weight at which implicit affinity reaches ~63%. One "going" = 1, one "interested" = 0.5. */
const RSVP_SCALE = 2;
/** Distance at which the distance score halves. */
const DISTANCE_HALF_KM = 5;
/** Days ahead at which the "soon" score halves. */
const SOON_HALF_DAYS = 7;
/** Recurring shows and multi-night runs would otherwise fill the list. */
const MAX_PER_VENUE = 2;

/**
 * 0..1 affinity per category. Picked and RSVP signals combine like independent
 * probabilities, so either alone counts and both together count more.
 */
export function categoryAffinity(signals: InterestSignals): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of signals.picked) out.set(id, PICKED_AFFINITY);
  for (const r of signals.rsvps) {
    const weight = r.going + 0.5 * r.interested;
    if (weight <= 0) continue;
    const implicit = 1 - Math.exp(-weight / RSVP_SCALE);
    const explicit = out.get(r.categoryId) ?? 0;
    out.set(r.categoryId, 1 - (1 - explicit) * (1 - implicit));
  }
  return out;
}

export function hasInterests(signals: InterestSignals): boolean {
  return signals.picked.length > 0 || signals.artists.length > 0 || signals.rsvps.some((r) => r.going + r.interested > 0);
}

export type Candidate = MapEvent & {
  distanceKm: number;
  /** Who of the user's artists plays, as the user wrote the names. */
  likedArtists: readonly string[];
};

export function scoreEvent(
  e: Candidate,
  affinity: ReadonlyMap<string, number>,
  now: Date,
): { score: number; interest: number } {
  const interest = e.likedArtists.length ? 1 : (affinity.get(e.categoryId) ?? 0);
  const distance = 1 / (1 + e.distanceKm / DISTANCE_HALF_KM);
  // Events already running count as starting now.
  const days = Math.max(0, (new Date(e.startsAt).getTime() - now.getTime()) / 86_400_000);
  const soon = 1 / (1 + days / SOON_HALF_DAYS);
  const w = RECOMMEND_WEIGHTS;
  return { score: w.interest * interest + w.distance * distance + w.soon * soon, interest };
}

/** Short, human reasons shown under each pick, strongest first. */
export function reasonsFor(e: Candidate, signals: InterestSignals): string[] {
  const reasons: string[] = [];
  const name = categoryName(e.categoryId);
  const r = signals.rsvps.find((x) => x.categoryId === e.categoryId);
  if (e.likedArtists.length) reasons.push(`You like ${listNames(e.likedArtists)}`);
  else if (r && r.going > 0) reasons.push(`You RSVPed to ${r.going} ${name.toLowerCase()} ${r.going === 1 ? "event" : "events"}`);
  else if (signals.picked.includes(e.categoryId)) reasons.push(`You like ${name.toLowerCase()}`);
  else if (r && r.interested > 0) reasons.push(`You were interested in ${name.toLowerCase()}`);
  const miles = e.distanceKm / KM_PER_MILE;
  reasons.push(miles < 0.1 ? "Less than 0.1 miles away" : `${miles.toFixed(1)} miles away`);
  return reasons;
}

/** "A", "A and B", "A, B and C". */
function listNames(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Ranks candidates for one user: puts liked artists first, drops categories with
 * no interest, scores the rest, then keeps at most `MAX_PER_VENUE` per venue and
 * one per repeated title so a residency or nightly show doesn't take every slot.
 * Liked artists are all kept, however many play at one venue.
 */
export function rankRecommendations(
  candidates: readonly Candidate[],
  signals: InterestSignals,
  { now, limit }: { now: Date; limit: number },
): RecommendedEvent[] {
  const affinity = categoryAffinity(signals);
  const scored = candidates
    .map((e) => ({ e, liked: e.likedArtists.length > 0, ...scoreEvent(e, affinity, now) }))
    .filter((s) => s.interest > 0)
    .sort((a, b) => Number(b.liked) - Number(a.liked) || b.score - a.score || a.e.startsAt.localeCompare(b.e.startsAt));

  const perVenue = new Map<string, number>();
  const titles = new Set<string>();
  const out: RecommendedEvent[] = [];
  for (const { e, liked, score } of scored) {
    if (out.length >= limit) break;
    const venueKey = e.venueName ?? `${e.lat.toFixed(4)},${e.lng.toFixed(4)}`;
    const titleKey = `${venueKey}|${e.title.trim().toLowerCase()}`;
    if (titles.has(titleKey) || (!liked && (perVenue.get(venueKey) ?? 0) >= MAX_PER_VENUE)) continue;
    titles.add(titleKey);
    perVenue.set(venueKey, (perVenue.get(venueKey) ?? 0) + 1);
    const { likedArtists: _, ...event } = e;
    out.push({ ...event, score: Math.round(score * 1000) / 1000, reasons: reasonsFor(e, signals) });
  }
  return out;
}
