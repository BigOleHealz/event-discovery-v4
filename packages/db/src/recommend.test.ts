import { describe, expect, it } from "vitest";
import { categoryAffinity, hasInterests, rankRecommendations, type Candidate } from "./recommend";

const now = new Date("2026-12-19T17:00:00Z");
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();

let n = 0;
function ev(over: Partial<Candidate>): Candidate {
  n += 1;
  return {
    id: `e${n}`,
    title: `Event ${n}`,
    description: null,
    categoryId: "music",
    startsAt: inDays(1),
    endsAt: null,
    lat: 39.95,
    lng: -75.16,
    venueName: `Venue ${n}`,
    venueAddress: null,
    url: null,
    imageUrl: null,
    priceMin: null,
    priceMax: null,
    currency: null,
    distanceKm: 1,
    ...over,
  };
}

describe("categoryAffinity", () => {
  it("gives picked categories a base affinity and RSVPs raise it", () => {
    const a = categoryAffinity({ picked: ["music"], rsvps: [{ categoryId: "music", going: 2, interested: 0 }] });
    const b = categoryAffinity({ picked: ["music"], rsvps: [] });
    expect(b.get("music")).toBeCloseTo(0.8);
    expect(a.get("music")!).toBeGreaterThan(b.get("music")!);
    expect(a.get("music")!).toBeLessThanOrEqual(1);
  });

  it("learns categories from RSVPs alone, 'going' more than 'interested'", () => {
    const a = categoryAffinity({
      picked: [],
      rsvps: [
        { categoryId: "comedy", going: 1, interested: 0 },
        { categoryId: "film", going: 0, interested: 1 },
      ],
    });
    expect(a.get("comedy")!).toBeGreaterThan(a.get("film")!);
    expect(a.get("film")!).toBeGreaterThan(0);
  });

  it("reports when there is nothing to go on", () => {
    expect(hasInterests({ picked: [], rsvps: [] })).toBe(false);
    expect(hasInterests({ picked: [], rsvps: [{ categoryId: "film", going: 0, interested: 1 }] })).toBe(true);
  });
});

describe("rankRecommendations", () => {
  const rank = (cands: Candidate[], picked: string[], rsvps: Parameters<typeof categoryAffinity>[0]["rsvps"] = []) =>
    rankRecommendations(cands, { picked, rsvps }, { now, limit: 10 });

  it("leaves out categories the user has no interest in", () => {
    const out = rank([ev({ categoryId: "music" }), ev({ categoryId: "sports" })], ["music"]);
    expect(out.map((e) => e.categoryId)).toEqual(["music"]);
  });

  it("prefers closer and sooner events in the same category", () => {
    const far = ev({ distanceKm: 12 });
    const near = ev({ distanceKm: 0.5 });
    const later = ev({ distanceKm: 0.5, startsAt: inDays(20) });
    const out = rank([far, later, near], ["music"]);
    expect(out.map((e) => e.id)).toEqual([near.id, later.id, far.id]);
  });

  it("ranks a stronger interest above a slightly closer weak one", () => {
    const loved = ev({ categoryId: "comedy", distanceKm: 3 });
    const meh = ev({ categoryId: "film", distanceKm: 1 });
    const out = rank([meh, loved], [], [
      { categoryId: "comedy", going: 4, interested: 0 },
      { categoryId: "film", going: 0, interested: 1 },
    ]);
    expect(out[0]!.id).toBe(loved.id);
  });

  it("caps picks per venue and drops repeats of the same show", () => {
    const venue = { venueName: "The Fillmore" };
    const out = rank(
      [
        ev({ ...venue, title: "Residency" }),
        ev({ ...venue, title: "Residency", startsAt: inDays(2) }),
        ev({ ...venue, title: "Other show" }),
        ev({ ...venue, title: "Third show" }),
      ],
      ["music"],
    );
    expect(out).toHaveLength(2);
    expect(new Set(out.map((e) => e.title)).size).toBe(2);
  });

  it("explains each pick", () => {
    const [pick] = rank([ev({ categoryId: "comedy", distanceKm: 0.1 })], ["comedy"]);
    expect(pick!.reasons).toEqual(["You like comedy", "Less than 0.1 miles away"]);
    const [went] = rank([ev({ categoryId: "comedy", distanceKm: 2.25 })], [], [
      { categoryId: "comedy", going: 2, interested: 0 },
    ]);
    expect(went!.reasons).toEqual(["You RSVPed to 2 comedy events", "1.4 miles away"]);
  });

  it("respects the limit", () => {
    const many = Array.from({ length: 30 }, () => ev({}));
    expect(rankRecommendations(many, { picked: ["music"], rsvps: [] }, { now, limit: 5 })).toHaveLength(5);
  });
});
