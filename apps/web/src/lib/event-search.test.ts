import { describe, expect, it } from "vitest";
import { parseEventSearch } from "./event-search";

const p = (q: string) => parseEventSearch(new URLSearchParams(q));

describe("parseEventSearch", () => {
  it("requires a bbox", () => {
    expect(p("").ok).toBe(false);
  });
  it("parses bbox, categories and dates", () => {
    const r = p("bbox=-75.3,39.85,-75,40.05&categories=music,comedy&from=2026-12-20&limit=50");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.search.bbox).toEqual([-75.3, 39.85, -75, 40.05]);
    expect(r.search.categoryIds).toEqual(["music", "comedy"]);
    expect(r.search.from?.toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(r.search.limit).toBe(50);
  });
  it("rejects unknown categories and bad dates", () => {
    expect(p("bbox=-75.3,39.85,-75,40.05&categories=music,raves").ok).toBe(false);
    expect(p("bbox=-75.3,39.85,-75,40.05&to=tomorrow").ok).toBe(false);
  });
  it("parses time of day, time zone and a radius around a point", () => {
    const r = p("bbox=-75.3,39.85,-75,40.05&timeOfDay=evening,night&tz=America/New_York&near=-75.16,39.95&radiusKm=5");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.search.timeOfDay).toEqual(["evening", "night"]);
    expect(r.search.timeZone).toBe("America/New_York");
    expect(r.search.near).toEqual({ lng: -75.16, lat: 39.95, radiusKm: 5 });
  });
  it("parses keywords and rejects ones it can't use", () => {
    const base = "bbox=-75.3,39.85,-75,40.05";
    const r = p(`${base}&q=%20city%20winery%20`);
    expect(r.ok && r.search.keywords).toBe("city winery");
    const blank = p(`${base}&q=`);
    expect(blank.ok && blank.search.keywords).toBe(undefined);
    expect(p(`${base}&q=!!!`).ok).toBe(false);
    expect(p(`${base}&q=${"a".repeat(121)}`).ok).toBe(false);
  });
  it("rejects bad time of day, time zone, point or radius", () => {
    const base = "bbox=-75.3,39.85,-75,40.05";
    expect(p(`${base}&timeOfDay=dawn`).ok).toBe(false);
    expect(p(`${base}&tz=Mars/Base`).ok).toBe(false);
    expect(p(`${base}&near=-75.16&radiusKm=5`).ok).toBe(false);
    expect(p(`${base}&near=-75.16,39.95`).ok).toBe(false);
    expect(p(`${base}&near=-75.16,39.95&radiusKm=0`).ok).toBe(false);
  });
});
