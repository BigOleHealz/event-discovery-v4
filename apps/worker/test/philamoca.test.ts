import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizedEventSchema } from "@event-discovery/db/types";
import { eventsFromPhilamoca } from "../src/adapters/philamoca";
import { renderedVenuesAdapter } from "../src/adapters/rendered-venues";
import { type AdapterContext, SourceSkipped } from "../src/adapters/types";
import { RENDERED_VENUES } from "../src/sources/philly-rendered";

const html = readFileSync(new URL("./fixtures/philamoca.html", import.meta.url), "utf8");
const venue = RENDERED_VENUES.find((v) => v.name === "PhilaMOCA")!;

describe("PhilaMOCA", () => {
  const events = eventsFromPhilamoca("rendered-venues", html, venue);

  it("reads each public event at its show time, and leaves out private parties", () => {
    expect(events.map((e) => [e.title, e.startsAt.toISOString(), e.categoryId])).toEqual([
      ["SPIRIT TASTING", "2026-12-27T00:30:00.000Z", "film"],
      ["Abbatia", "2026-12-28T00:30:00.000Z", "music"],
      ["ERASERHEAD (1977)", "2027-01-16T00:30:00.000Z", "film"],
      ["The Late(ish) Poetry Show", "2027-01-02T01:30:00.000Z", "arts-theatre"],
    ]);
    for (const e of events) expect(normalizedEventSchema.safeParse(e).success).toBe(true);
  });

  it("reads prices, ticket links, support acts and the poster", () => {
    expect(events[0]).toMatchObject({ priceMin: 12, priceMax: 12, url: "https://www.etix.com/ticket/p/53126404/", venue: { name: "PhilaMOCA", lat: venue.lat } });
    expect(events[0]!.imageUrl).toMatch(/^https:\/\/www\.philamoca\.org\/wp-content\//);
    // No ticket link: fall back to the page itself.
    expect(events[1]).toMatchObject({ url: venue.url, priceMin: 15 });
    expect(events[1]!.description).toMatch(/^Naked Lightbulb presents Abbatia\. w\/ Cold Court/);
    expect(events[3]).toMatchObject({ priceMin: 15, priceMax: 25 });
  });

  it("gives a regular night a different id for each date", () => {
    const later = html.replaceAll('datetime="2027-01-01"', 'datetime="2027-02-05"');
    const id = (h: string) => eventsFromPhilamoca("rendered-venues", h, venue)[3]!.externalId;
    expect(id(html)).toBe("philamoca-2027-01-01-late-ish-poetry");
    expect(id(later)).toBe("philamoca-2027-02-05-late-ish-poetry");
  });

  it("notices cancelled and postponed events", () => {
    const status = (h: string) => eventsFromPhilamoca("rendered-venues", h, venue)[0]!.status;
    expect(status(html)).toBe("scheduled");
    expect(status(html.replace("event--tickets-available", "event--cancelled"))).toBe("cancelled");
    expect(status(html.replace(">$12<", ">Postponed<"))).toBe("postponed");
  });

  it("is imported without a browser or an Anthropic key", async () => {
    const ctx = {
      signal: new AbortController().signal, now: new Date(), until: new Date(), log: () => {}, reportVenue: () => {}, reportUnread: () => {},
      http: { text: async () => html },
    } as unknown as AdapterContext;
    const adapter = renderedVenuesAdapter("rendered-venues", [venue], () => {
      throw new Error("opened a browser");
    });
    const out = [];
    for await (const e of adapter.fetchEvents({ id: "rendered-venues", name: "", baseUrl: null, config: {} }, ctx)) out.push(e);
    expect(out).toHaveLength(4);
  });

  it("fails the source when its page breaks and the other venues only lack a key", async () => {
    const key = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const ctx = {
      signal: new AbortController().signal, now: new Date(), until: new Date(), log: () => {}, reportVenue: () => {}, reportUnread: () => {},
      http: { text: async () => { throw new Error("fetch failed"); } },
    } as unknown as AdapterContext;
    const needsClaude = { ...venue, name: "Needs Claude", format: undefined };
    const renderer = { render: async (url: string) => ({ url, html: "<p>Shows</p>", text: "Shows" }) } as never;
    const read = async (venues: typeof RENDERED_VENUES) => {
      for await (const _ of renderedVenuesAdapter("rendered-venues", venues, () => renderer)
        .fetchEvents({ id: "rendered-venues", name: "", baseUrl: null, config: {} }, ctx)) { /* none expected */ }
    };
    try {
      await expect(read([needsClaude, venue])).rejects.toThrow("1 of 2 venue pages failed to load");
      await expect(read([needsClaude])).rejects.toThrow(SourceSkipped);
    } finally {
      if (key) process.env.ANTHROPIC_API_KEY = key;
    }
  });
});
