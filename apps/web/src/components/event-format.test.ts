import { describe, expect, it } from "vitest";
import { formatPrice } from "./event-format";

describe("formatPrice", () => {
  it("handles unknown, free, single and ranged prices", () => {
    expect(formatPrice({ priceMin: null, priceMax: null })).toBeNull();
    expect(formatPrice({ priceMin: "0", priceMax: "0" })).toBe("Free");
    expect(formatPrice({ priceMin: "25", priceMax: "25" })).toBe("$25");
    expect(formatPrice({ priceMin: "18", priceMax: "22.5" })).toBe("$18–$22.50");
    expect(formatPrice({ priceMin: "12", priceMax: null })).toBe("$12");
  });
});
