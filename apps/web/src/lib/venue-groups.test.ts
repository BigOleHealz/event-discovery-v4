import type { MapEvent } from "@event-discovery/db/types";
import { describe, expect, it } from "vitest";
import { groupByLocation, sharedCategory } from "./venue-groups";

const ev = (id: string, lat: number, lng: number, categoryId = "music"): MapEvent => ({
  id,
  title: id,
  description: null,
  categoryId,
  startsAt: "2026-12-20T01:00:00.000Z",
  endsAt: null,
  lat,
  lng,
  venueName: "V",
  venueAddress: null,
  url: null,
  imageUrl: null,
  priceMin: null,
  priceMax: null,
  currency: null,
});

describe("groupByLocation", () => {
  it("merges events at the same spot and keeps others apart", () => {
    const groups = groupByLocation([
      ev("a", 39.9603, -75.158),
      ev("b", 39.9688, -75.1345),
      ev("c", 39.96030001, -75.15800001),
    ]);
    expect(groups.map((g) => g.events.map((e) => e.id))).toEqual([["a", "c"], ["b"]]);
  });
  it("reports a shared category only when all events agree", () => {
    const [same] = groupByLocation([ev("a", 1, 1, "music"), ev("b", 1, 1, "music")]);
    const [mixed] = groupByLocation([ev("a", 1, 1, "music"), ev("b", 1, 1, "comedy")]);
    expect(sharedCategory(same!)).toBe("music");
    expect(sharedCategory(mixed!)).toBeNull();
  });
});
