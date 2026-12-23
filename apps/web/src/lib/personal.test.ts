import { describe, expect, it } from "vitest";
import { artistBodySchema, FOR_YOU_RADIUS_KM, interestsBodySchema, parseRecommendationQuery, rsvpBodySchema } from "./personal";

describe("parseRecommendationQuery", () => {
  const parse = (q: string) => parseRecommendationQuery(new URLSearchParams(q));

  it("defaults the radius", () => {
    const r = parse("near=-75.16,39.95");
    expect(r.ok && r.query.near).toEqual({ lng: -75.16, lat: 39.95, radiusKm: FOR_YOU_RADIUS_KM });
  });

  it("takes the same filters as the event search", () => {
    const r = parse(
      "near=-75.16,39.95&categories=music,comedy&from=2026-12-20T00:00:00Z&to=2026-12-21T00:00:00Z&timeOfDay=evening&tz=America/New_York",
    );
    expect(r).toMatchObject({
      ok: true,
      query: {
        categoryIds: ["music", "comedy"],
        from: new Date("2026-12-20T00:00:00Z"),
        to: new Date("2026-12-21T00:00:00Z"),
        timeOfDay: ["evening"],
        timeZone: "America/New_York",
      },
    });
    expect(parse("near=-75.16,39.95&categories=polka").ok).toBe(false);
  });

  it("rejects bad input", () => {
    expect(parse("").ok).toBe(false);
    expect(parse("near=-75.16").ok).toBe(false);
    expect(parse("near=200,39").ok).toBe(false);
    expect(parse("near=-75,39&radiusKm=0").ok).toBe(false);
    expect(parse("near=-75,39&limit=500").ok).toBe(false);
  });
});

describe("body schemas", () => {
  it("accepts known categories only", () => {
    expect(interestsBodySchema.safeParse({ categoryIds: ["music", "comedy"] }).success).toBe(true);
    expect(interestsBodySchema.safeParse({ categoryIds: ["polka"] }).success).toBe(false);
  });

  it("accepts going, interested or null", () => {
    expect(rsvpBodySchema.safeParse({ status: null }).success).toBe(true);
    expect(rsvpBodySchema.safeParse({ status: "going" }).success).toBe(true);
    expect(rsvpBodySchema.safeParse({ status: "maybe" }).success).toBe(false);
  });
});

describe("artistBodySchema", () => {
  it("tidies the name and rejects empty or very long ones", () => {
    expect(artistBodySchema.parse({ name: "  Low   Cut Connie " })).toEqual({ name: "Low Cut Connie" });
    expect(artistBodySchema.safeParse({ name: "   " }).success).toBe(false);
    expect(artistBodySchema.safeParse({ name: "x".repeat(81) }).success).toBe(false);
    expect(artistBodySchema.safeParse({}).success).toBe(false);
  });
});
