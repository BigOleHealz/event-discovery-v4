import { describe, expect, it } from "vitest";
import { nyDate } from "./seed";
import { bboxSchema, normalizedEventSchema } from "./types";
import { CATEGORIES, categoryColor, isCategoryId } from "./categories";

describe("nyDate", () => {
  it("handles Eastern Standard Time (UTC-5)", () => {
    const now = new Date("2026-12-19T15:00:00Z");
    expect(nyDate(0, 20, now).toISOString()).toBe("2026-12-20T01:00:00.000Z");
  });
  it("handles Eastern Daylight Time (UTC-4)", () => {
    const now = new Date("2026-07-01T15:00:00Z");
    expect(nyDate(1, 9, now).toISOString()).toBe("2026-07-02T13:00:00.000Z");
  });
});

describe("categories", () => {
  it("has unique ids and hex colours", () => {
    expect(new Set(CATEGORIES.map((c) => c.id)).size).toBe(CATEGORIES.length);
    for (const c of CATEGORIES) expect(c.color).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("falls back to grey for unknown ids", () => {
    expect(isCategoryId("nope")).toBe(false);
    expect(categoryColor("nope")).toBe("#6b7280");
  });
});

describe("schemas", () => {
  it("rejects an inverted bbox", () => {
    expect(bboxSchema.safeParse([-75, 40, -74, 39]).success).toBe(false);
    expect(bboxSchema.safeParse([-75.3, 39.85, -75, 40.05]).success).toBe(true);
  });
  it("accepts a minimal normalized event", () => {
    const r = normalizedEventSchema.safeParse({
      sourceId: "ticketmaster",
      externalId: "abc",
      title: "Show",
      startsAt: "2026-12-20T01:00:00Z",
      venue: { name: "Union Transfer" },
    });
    expect(r.success).toBe(true);
  });
});
