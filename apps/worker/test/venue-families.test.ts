import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizedEventSchema } from "@event-discovery/db/types";
import { type AegEvent, normalizeAegEvent } from "../src/adapters/aeg-venues";
import { normalizeCityWineryEvent } from "../src/adapters/city-winery";
import { detailLinks, normalizeJsonLdEvent } from "../src/adapters/jsonld-venues";
import { sameStreetAddress } from "../src/lib/address";
import { categoryAtVenue } from "../src/pipeline/categorize";
import { PHILLY_AEG_VENUES } from "../src/sources/philly-aeg";
import { PHILLY_JSONLD_VENUES, PHILLY_ROCKHOUSE_VENUES } from "../src/sources/philly-venues";
import { RENDERED_VENUES } from "../src/sources/philly-rendered";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("AEG venue feeds", () => {
  const ut = PHILLY_AEG_VENUES.find((v) => v.name === "Union Transfer")!;
  const raw = JSON.parse(fixture("aeg-events.json")).events as AegEvent[];
  const events = raw.map((e) => normalizeAegEvent("axs-venues", e, ut));

  it("maps an event with its offset time, venue page link and largest image", () => {
    const e = events[0]!;
    expect(normalizedEventSchema.safeParse(e).success).toBe(true);
    expect(e).toMatchObject({
      externalId: "1693128",
      url: "https://utphilly.com/events/detail/?event_id=1693128",
      venue: { name: "Union Transfer", address: "1026 Spring Garden St", postalCode: "19123", lat: 39.9615 },
      imageUrl: expect.stringMatching(/^https:\/\/images\.discovery-prod\.axs\.com\//),
    });
    expect(e.startsAt.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    // "$0" in the feed means no published price.
    expect(e.priceMin).toBeUndefined();
  });

  it("lets nightlife override a music venue's default, reads prices and status, skips private events", () => {
    expect(events[1]).toMatchObject({ title: "Dumb Nathan Fielder Rave (21+ Event)", categoryId: "nightlife" });
    expect(events[2]).toMatchObject({ status: "cancelled", priceMin: 25, priceMax: 30, currency: "USD" });
    expect(events[3]).toBeNull();
  });
});

describe("venues whose event pages carry the JSON-LD", () => {
  it("picks event links from a list page, resolved and de-duplicated", () => {
    const html = `
      <a href="/event/capyac/johnny-brendas/philadelphia-pennsylvania/">CAPYAC</a>
      <a class="x" href="https://johnnybrendas.com/event/capyac/johnny-brendas/philadelphia-pennsylvania/">Tickets</a>
      <a href='https://johnnybrendas.com/event/soak/?a=1&amp;b=2'>SOAK</a>
      <a href="https://www.etix.com/ticket/p/1">Etix</a>
      <a href="/about/">About</a>`;
    expect(detailLinks(html, "https://johnnybrendas.com/events/", PHILLY_ROCKHOUSE_VENUES[0]!.detailLinks!)).toEqual([
      "https://johnnybrendas.com/event/capyac/johnny-brendas/philadelphia-pennsylvania/",
      "https://johnnybrendas.com/event/soak/?a=1&b=2",
    ]);
  });

  it("keeps a Rockhouse event at the venue, decodes its name and treats price 0 as unknown", () => {
    const kfn = PHILLY_ROCKHOUSE_VENUES.find((v) => v.name === "Kung Fu Necktie")!;
    const e = normalizeJsonLdEvent(
      {
        "@type": "Event",
        name: "Cannibal Kids ~ Yellow Shoots",
        startDate: "2027-03-10T19:00:00-0500",
        url: "https://kungfunecktie.com/event/cannibal-kids/kung-fu-necktie/philadelphia-pennsylvania/",
        location: { "@type": "Place", name: "Kung Fu Necktie &#8211; KFN", address: "1250 North Front Street, Philadelphia, Pennsylvania" },
        offers: { "@type": "Offer", price: 0 },
      },
      "https://kungfunecktie.com/event/cannibal-kids/",
      kfn,
    )!;
    expect(e.venue).toMatchObject({ name: "Kung Fu Necktie", address: "1250 N Front St", lat: 39.9698 });
    expect(e.priceMin).toBeUndefined();
    // "Kids" in a band name doesn't make it a family event at a music venue.
    expect(e.categoryId).toBe("music");
    expect(e.startsAt.toISOString()).toBe("2027-03-11T00:00:00.000Z");
  });
});

describe("City Winery", () => {
  const venue = { name: "City Winery Philadelphia", url: "https://citywinery.com/pages/events/philadelphia", address: "990 Filbert St", lat: 39.9525, lng: -75.1563 };
  const events = (JSON.parse(fixture("city-winery.json")).events as Record<string, unknown>[]).map((n) => normalizeCityWineryEvent(n, venue)!);

  it("keeps both sets of a show, reads the Central-time offset correctly and fixes the ticket host", () => {
    const [early, late] = events;
    expect(normalizedEventSchema.safeParse(early).success).toBe(true);
    // 15:00-06:00 is 4 pm in Philadelphia, as the site shows.
    expect(early!.startsAt.toISOString()).toBe("2026-12-20T21:00:00.000Z");
    expect(late!.externalId).not.toBe(early!.externalId);
    expect(early!.url).toMatch(/^https:\/\/tickets\.citywinery\.com\/event\//);
    expect(early).toMatchObject({ title: "Damien Escobar", categoryId: "music", venue: { name: "City Winery Philadelphia", address: "990 Filbert St", lat: 39.9525 } });
  });

  it("categorises from the site's genres", () => {
    expect(events[2]!.categoryId).toBe("comedy");
  });
});

describe("show-page link patterns", () => {
  it("picks Wilma show pages but not the archive or feed", () => {
    const wilma = PHILLY_JSONLD_VENUES.find((v) => v.name === "Wilma Theater")!;
    const html = `<a href="https://wilmatheater.org/event/">All</a><a href="https://wilmatheater.org/event/feed/">RSS</a>
      <a href="https://wilmatheater.org/event/the-animal-farm-project/">Animal Farm</a><a href="https://wilmatheater.org/event/fete-2026/">Fete</a>`;
    expect(detailLinks(html, wilma.url, wilma.detailLinks!)).toEqual([
      "https://wilmatheater.org/event/the-animal-farm-project/",
      "https://wilmatheater.org/event/fete-2026/",
    ]);
  });

  it("picks Arden production pages", () => {
    const arden = RENDERED_VENUES.find((v) => v.name === "Arden Theatre")!;
    const html = `<a href="https://ardentheatre.org/production/nativegardens/">Native Gardens</a><a href="https://ardentheatre.org/productions/past-productions/">Past</a>`;
    expect(detailLinks(html, arden.url, arden.detailLinks!)).toEqual(["https://ardentheatre.org/production/nativegardens/"]);
  });
});

describe("helpers", () => {
  it("treats spelled-out and abbreviated street addresses as the same building", () => {
    expect(sameStreetAddress("1201 Frankford Avenue, Philadelphia, Pennsylvania", "1201 N Frankford Ave")).toBe(true);
    expect(sameStreetAddress("1250 North Front Street", "1250 N Front St")).toBe(true);
    expect(sameStreetAddress("1250 N Front St", "1250 N 2nd St")).toBe(false);
    expect(sameStreetAddress("LOVE Park", "LOVE Park")).toBe(false);
  });

  it("limits keyword categories at a venue", () => {
    const venue = { defaultCategoryId: "music" as const, ruleCategories: ["nightlife" as const] };
    expect(categoryAtVenue(venue, "Emo Night Dance Party")).toBe("nightlife");
    expect(categoryAtVenue(venue, "Story time for kids")).toBe("music");
    expect(categoryAtVenue({ categoryId: "comedy" }, "Dance party")).toBe("comedy");
    expect(categoryAtVenue({}, "Story time for kids")).toBe("family");
  });
});
