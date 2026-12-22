import { describe, expect, it } from "vitest";
import { latBelow, settle, snapHeights } from "./sheet";

describe("settle", () => {
  const h = snapHeights(664);

  it("goes to the nearest position when released slowly", () => {
    expect(settle(h.peek + 20, 0, h)).toBe("peek");
    expect(settle(h.half + 20, 0.1, h)).toBe("half");
    expect(settle(h.full - 20, -0.1, h)).toBe("full");
  });

  it("follows a flick even when another position is nearer", () => {
    expect(settle(h.half + 10, 1, h)).toBe("full");
    expect(settle(h.half - 10, -1, h)).toBe("peek");
    expect(settle(h.peek + 10, 1, h)).toBe("half");
  });

  it("stays at the ends when flicked past them", () => {
    expect(settle(h.full, 2, h)).toBe("full");
    expect(settle(h.peek, -2, h)).toBe("peek");
  });
});

describe("snapHeights", () => {
  it("never makes full shorter than half on a very short screen", () => {
    const h = snapHeights(220);
    expect(h.full).toBeGreaterThanOrEqual(h.half);
  });
});

describe("latBelow", () => {
  it("moves the centre south, by less when zoomed in", () => {
    const far = 39.9526 - latBelow(39.9526, 100, 13);
    const near = 39.9526 - latBelow(39.9526, 100, 14);
    expect(far).toBeGreaterThan(0);
    expect(near).toBeCloseTo(far / 2, 4);
  });

  it("is a no-op for a zero offset", () => {
    expect(latBelow(39.9526, 0, 13)).toBeCloseTo(39.9526, 9);
  });
});
