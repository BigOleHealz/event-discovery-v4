import { describe, expect, it } from "vitest";
import { directionsHref, formatPrice, formatWhen } from "./event-format";

describe("formatPrice", () => {
  it("handles unknown, free, single and ranged prices", () => {
    expect(formatPrice({ priceMin: null, priceMax: null })).toBeNull();
    expect(formatPrice({ priceMin: "0", priceMax: "0" })).toBe("Free");
    expect(formatPrice({ priceMin: "25", priceMax: "25" })).toBe("$25");
    expect(formatPrice({ priceMin: "18", priceMax: "22.5" })).toBe("$18–$22.50");
    expect(formatPrice({ priceMin: "12", priceMax: null })).toBe("$12");
  });
});

describe("formatWhen", () => {
  it("uses the event's local time wherever it runs", () => {
    expect(formatWhen("2026-12-23T01:00:00.000Z")).toBe("Tue, Dec 22, 8:00 PM");
  });
  it("adds the last day only when an event runs over several", () => {
    const start = "2027-01-29T01:00:00.000Z";
    expect(formatWhen(start, "2027-02-01T05:00:00.000Z")).toBe("Thu, Jan 28, 8:00 PM, until Sun, Jan 31");
    expect(formatWhen(start, "2027-01-29T07:00:00.000Z")).toBe("Thu, Jan 28, 8:00 PM");
  });
  it("doesn't show midnight when the source gave only a date", () => {
    expect(formatWhen("2027-02-28T05:00:00.000Z")).toBe("Sun, Feb 28, time not listed");
  });
});

describe("directionsHref", () => {
  it("prefers the address, and falls back to coordinates", () => {
    const at = { lat: 39.95, lng: -75.16 };
    expect(directionsHref({ ...at, venueName: "LOVE Park", venueAddress: "1599 JFK Blvd" })).toContain(
      "destination=LOVE%20Park%2C%201599%20JFK%20Blvd",
    );
    expect(directionsHref({ ...at, venueName: "Somewhere", venueAddress: null })).toContain("destination=39.95%2C-75.16");
  });
});
