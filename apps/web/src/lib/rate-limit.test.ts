import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("limits each key on its own and starts again in the next window", () => {
    const l = createRateLimiter({ limit: 2, windowMs: 1000 });
    expect([l.allow("a", 5000), l.allow("a", 5001), l.allow("a", 5002)]).toEqual([true, true, false]);
    expect(l.allow("b", 5003)).toBe(true);
    expect(l.allow("a", 6000)).toBe(true);
  });
});
