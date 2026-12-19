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
});
