import { describe, expect, it } from "vitest";
import { COVERED_AREA, isCovered } from "./coverage";

describe("isCovered", () => {
  it("takes in the city and its suburbs", () => {
    expect(isCovered(COVERED_AREA.center)).toBe(true);
    expect(isCovered({ lat: 40.1304, lng: -75.5149 })).toBe(true); // Phoenixville
    expect(isCovered({ lat: 40.2206, lng: -74.7597 })).toBe(true); // Trenton
  });
  it("leaves out other cities", () => {
    expect(isCovered({ lat: 40.7128, lng: -74.006 })).toBe(false); // New York
    expect(isCovered({ lat: 39.2904, lng: -76.6122 })).toBe(false); // Baltimore
    expect(isCovered({ lat: -33.87, lng: 151.21 })).toBe(false); // Sydney
  });
});
