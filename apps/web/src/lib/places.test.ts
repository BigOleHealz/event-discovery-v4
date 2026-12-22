import { describe, expect, it } from "vitest";
import { geocodePlace, normalizePlaceQuery } from "./places";

const reply = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("normalizePlaceQuery", () => {
  it("folds case and spacing, and rejects blank or very long text", () => {
    expect(normalizePlaceQuery("  Rittenhouse   Square ")).toBe("rittenhouse square");
    expect(normalizePlaceQuery(" ")).toBeNull();
    expect(normalizePlaceQuery(null)).toBeNull();
    expect(normalizePlaceQuery("x".repeat(121))).toBeNull();
  });
});

describe("geocodePlace", () => {
  it("returns the top match", async () => {
    const body = {
      status: "OK",
      results: [{ formatted_address: "Ardmore, PA, USA", geometry: { location: { lat: 40.0, lng: -75.29 } } }],
    };
    expect(await geocodePlace("ardmore, pa", "k", reply(body))).toEqual({
      label: "Ardmore, PA, USA",
      point: { lat: 40.0, lng: -75.29 },
    });
  });

  it("tells no match apart from a refusal, and keeps the key out of the error", async () => {
    expect(await geocodePlace("zzzz", "k", reply({ status: "ZERO_RESULTS", results: [] }))).toBeNull();
    const refused = geocodePlace("ardmore", "secret-key", reply({ status: "REQUEST_DENIED" }));
    await expect(refused).rejects.toThrow("Geocoding API: REQUEST_DENIED");
    await expect(refused).rejects.not.toThrow(/secret-key/);
  });
});
