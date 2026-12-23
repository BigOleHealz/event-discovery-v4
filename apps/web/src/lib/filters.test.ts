import { describe, expect, it } from "vitest";
import { activeFilterCount, bboxAround, bboxOf, buildEventQuery, buildRecommendationQuery, dateRange, DEFAULT_FILTERS, type Filters, formatMiles, milesToKm } from "./filters";

const f = (over: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...over });
// Saturday 19 Dec 2026, 2:30pm local.
const sat = new Date(2026, 11, 19, 14, 30);
// Wednesday 16 Dec 2026, 9am local.
const wed = new Date(2026, 11, 16, 9);

describe("dateRange", () => {
  it("is open-ended for any time", () => {
    expect(dateRange(DEFAULT_FILTERS, sat)).toEqual({ from: undefined, to: undefined });
  });
  it("today runs from now to the end of the day", () => {
    const r = dateRange(f({ datePreset: "today" }), sat);
    expect(r.from).toEqual(sat);
    expect(r.to).toEqual(new Date(2026, 11, 19, 23, 59, 59, 999));
  });
  it("tomorrow covers the whole next day", () => {
    const r = dateRange(f({ datePreset: "tomorrow" }), sat);
    expect(r.from).toEqual(new Date(2026, 11, 20));
    expect(r.to).toEqual(new Date(2026, 11, 20, 23, 59, 59, 999));
  });
  it("weekend starts Friday 5pm when it is still midweek", () => {
    const r = dateRange(f({ datePreset: "weekend" }), wed);
    expect(r.from).toEqual(new Date(2026, 11, 18, 17));
    expect(r.to).toEqual(new Date(2026, 11, 20, 23, 59, 59, 999));
  });
  it("weekend starts now when it is already the weekend", () => {
    const r = dateRange(f({ datePreset: "weekend" }), sat);
    expect(r.from).toEqual(sat);
    expect(r.to).toEqual(new Date(2026, 11, 20, 23, 59, 59, 999));
  });
  it("on Sunday the weekend ends tonight", () => {
    const sun = new Date(2026, 11, 20, 10);
    expect(dateRange(f({ datePreset: "weekend" }), sun).to).toEqual(new Date(2026, 11, 20, 23, 59, 59, 999));
  });
  it("custom range uses whole local days and never starts in the past", () => {
    const r = dateRange(f({ datePreset: "custom", customFrom: "2026-12-10", customTo: "2026-12-24" }), sat);
    expect(r.from).toEqual(sat);
    expect(r.to).toEqual(new Date(2026, 11, 24, 23, 59, 59, 999));
    const future = dateRange(f({ datePreset: "custom", customFrom: "2026-12-22", customTo: "" }), sat);
    expect(future.from).toEqual(new Date(2026, 11, 22));
    expect(future.to).toBeUndefined();
  });
});

describe("buildEventQuery", () => {
  const base = { bbox: [-75.3, 39.85, -75, 40.05] as [number, number, number, number], center: { lat: 39.9526, lng: -75.1652 }, now: sat, timeZone: "America/New_York" };
  it("sends only the bbox when nothing is filtered", () => {
    expect(buildEventQuery({ ...base, filters: DEFAULT_FILTERS })).toBe("bbox=-75.30000%2C39.85000%2C-75.00000%2C40.05000");
  });
  it("includes keywords", () => {
    const q = new URLSearchParams(buildEventQuery({ ...base, filters: DEFAULT_FILTERS, keywords: "r&b" }));
    expect(q.get("q")).toBe("r&b");
  });
  it("includes every active filter", () => {
    const q = new URLSearchParams(
      buildEventQuery({
        ...base,
        filters: f({ categories: ["music", "comedy"], datePreset: "tomorrow", times: ["evening"], radiusKm: 5 }),
      }),
    );
    expect(q.get("categories")).toBe("music,comedy");
    expect(q.get("from")).toBe(new Date(2026, 11, 20).toISOString());
    expect(q.get("timeOfDay")).toBe("evening");
    expect(q.get("tz")).toBe("America/New_York");
    expect(q.get("near")).toBe("-75.16520,39.95260");
    expect(q.get("radiusKm")).toBe("5");
  });
});

describe("bboxOf", () => {
  it("contains every point and never gets too small", () => {
    expect(bboxOf([])).toBeNull();
    expect(bboxOf([{ lat: 39.9, lng: -75.3 }, { lat: 40.1, lng: -75 }])).toEqual([-75.3, 39.9, -75, 40.1]);
    const [w, s, e, n] = bboxOf([{ lat: 40, lng: -75 }])!;
    expect(n - s).toBeCloseTo(2 / 111.32, 5);
    expect((w + e) / 2).toBeCloseTo(-75, 5);
  });
});

describe("buildRecommendationQuery", () => {
  it("sends the centre and radius plus the same filters, but no bbox", () => {
    const q = new URLSearchParams(
      buildRecommendationQuery({
        filters: f({ categories: ["music"], datePreset: "tomorrow", times: ["night"] }),
        center: { lat: 39.9526, lng: -75.1652 },
        radiusKm: 25,
        now: sat,
        timeZone: "America/New_York",
      }),
    );
    expect(q.get("bbox")).toBeNull();
    expect(q.get("near")).toBe("-75.16520,39.95260");
    expect(q.get("radiusKm")).toBe("25");
    expect(q.get("categories")).toBe("music");
    expect(q.get("from")).toBe(new Date(2026, 11, 20).toISOString());
    expect(q.get("timeOfDay")).toBe("night");
  });
});

describe("helpers", () => {
  it("counts active filters, treating each group once", () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount(f({ categories: ["music", "film"], times: ["night", "evening"], radiusKm: 3 }))).toBe(3);
  });
  it("makes a bbox that contains the radius", () => {
    const [w, s, e, n] = bboxAround({ lat: 40, lng: -75 }, 10);
    expect(n - s).toBeCloseTo(2 * (10 / 111.32), 5);
    expect(e - w).toBeGreaterThan(n - s);
  });
});

describe("miles", () => {
  it("round-trips the distance options for display", () => {
    expect([1, 3, 5, 10, 25].map((m) => formatMiles(milesToKm(m)))).toEqual([
      "1 mile",
      "3 miles",
      "5 miles",
      "10 miles",
      "25 miles",
    ]);
  });
});
