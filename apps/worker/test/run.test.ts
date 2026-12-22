import { describe, expect, it, vi } from "vitest";
import { jsonLdVenuesAdapter } from "../src/adapters/jsonld-venues";
import type { SourceAdapter } from "../src/adapters/types";
import { createHttpClient, type HttpClient } from "../src/lib/http";
import { googleGeocoder, limitGeocoder } from "../src/pipeline/geocode";
import { runSource } from "../src/pipeline/run";

const googleSays = (body: unknown) => googleGeocoder({ json: async () => body } as unknown as HttpClient, "k")!;

describe("geocoding limits", () => {
  it("stops after the run's own limit", async () => {
    const geocode = vi.fn(async () => null);
    const limited = limitGeocoder(geocode, 2);
    await limited.geocode("a");
    await limited.geocode("b");
    await expect(limited.geocode("c")).rejects.toThrow("limit of 2");
    expect(geocode).toHaveBeenCalledTimes(2);
    expect(limited.stopped()?.reason).toBe("limit");
  });

  it.each([
    ["OVER_QUERY_LIMIT", "limit"],
    ["OVER_DAILY_LIMIT", "limit"],
    ["REQUEST_DENIED", "refused"],
  ])("stops asking when Google answers %s", async (status, reason) => {
    const limited = limitGeocoder(googleSays({ status }), 10);
    await expect(limited.geocode("a")).rejects.toThrow(status);
    await expect(limited.geocode("b")).rejects.toThrow(status);
    expect(limited.used()).toBe(1);
    expect(limited.stopped()?.reason).toBe(reason);
  });

  it("carries on after a passing error", async () => {
    const limited = limitGeocoder(googleSays({ status: "UNKNOWN_ERROR" }), 10);
    await expect(limited.geocode("a")).rejects.toThrow("UNKNOWN_ERROR");
    expect(limited.stopped()).toBeUndefined();
  });
});

describe("run reports", () => {
  it("keeps API keys out of HTTP error messages", async () => {
    const http = createHttpClient({ minIntervalMs: 0, retries: 0, fetchImpl: async () => new Response("", { status: 401 }) });
    const err: Error = await http.json("https://api.test/x?apikey=s3cret&page=1").then(() => new Error("no error"), (e) => e);
    expect(err.message).toBe("HTTP 401 for https://api.test/x?apikey=***&page=1");
    await expect(http.json("https://api.test/x?address=a&key=s3cret")).rejects.toThrow(/key=\*\*\*$/);
  });

  it("names venues that gave no events", async () => {
    const adapter: SourceAdapter = {
      sourceId: "x",
      async *fetchEvents(_source, ctx) {
        ctx.reportVenue("Broken Hall", 0);
        ctx.reportVenue("Busy Hall", 1);
        yield { sourceId: "x", externalId: "1", title: "Jazz night", categoryId: "music", startsAt: new Date("2027-01-02T00:00:00Z"), venue: { name: "Busy Hall" } };
      },
    };
    const report = await runSource(adapter, { id: "x", name: "X", baseUrl: null, config: {} }, {
      db: null, resolveVenue: null, dryRun: true,
      ctx: { signal: new AbortController().signal, http: {} as HttpClient, now: new Date("2027-01-01"), until: new Date("2027-02-01"), log: () => {} },
    });
    expect(report).toMatchObject({ status: "ok", fetched: 1, emptyVenues: ["Broken Hall"] });
  });

  it("notes the pages a crawl could not read", async () => {
    const event = (n: number) =>
      `<script type="application/ld+json">{"@type":"Event","name":"Show ${n}","startDate":"2027-01-1${n}T20:00:00-05:00"}</script>`;
    const pages: Record<string, string> = {
      "https://a.test/events": [1, 2, 3, 4].map((n) => `<a href="/event/${n}">x</a>`).join(""),
      "https://a.test/event/1": event(1),
      "https://a.test/event/2": "<p>Checking your browser</p>",
    };
    const text = async (url: string) => {
      if (pages[url] == null) throw new Error(`HTTP 500 for ${url}`);
      return pages[url];
    };
    const adapter = jsonLdVenuesAdapter("x", [
      { name: "A", url: "https://a.test/events", detailLinks: "/event/", maxDetailPages: 3, address: "1 Test St" },
      { name: "B", url: "https://b.test/events", address: "2 Test St" },
    ]);
    const report = await runSource(adapter, { id: "x", name: "X", baseUrl: null, config: {} }, {
      db: null, resolveVenue: null, dryRun: true,
      ctx: { signal: new AbortController().signal, http: { text } as unknown as HttpClient, now: new Date("2027-01-01"), until: new Date("2027-02-01"), log: () => {} },
    });
    expect(report).toMatchObject({ status: "ok", fetched: 1 });
    // Over the page cap, unreadable, failed; then a whole venue.
    expect([...new Set(report.unread)].sort()).toEqual(["https://a.test/event/2", "https://a.test/event/3", "https://a.test/event/4", "https://b.test"]);
  });
});
