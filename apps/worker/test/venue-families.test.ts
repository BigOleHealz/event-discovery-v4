import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizedEventSchema } from "@event-discovery/db/types";
import { type AegEvent, eventsFromAegHtml, normalizeAegEvent } from "../src/adapters/aeg-venues";
import { normalizeCityWineryEvent } from "../src/adapters/city-winery";
import { type ColonialPost, colonialTheatre, eventsFromColonialPost } from "../src/adapters/colonial-theatre";
import { detailLinks, eventsFromHtml, normalizeJsonLdEvent } from "../src/adapters/jsonld-venues";
import { eventsFromPennCard } from "../src/adapters/penn-museum";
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

describe("AEG list pages without a feed", () => {
  const keswick = PHILLY_AEG_VENUES.find((v) => v.name === "Keswick Theatre")!;
  const events = eventsFromAegHtml("axs-venues", fixture("keswick.html"), keswick);

  it("reads each show's title, local time, tour name and own page", () => {
    expect(events.map((e) => [e.title, e.startsAt.toISOString()])).toEqual([
      ["Bubba Bash 2027", "2027-01-10T01:00:00.000Z"],
      ["Bored Teachers", "2027-01-22T00:30:00.000Z"],
      ["Amber Autry", "2027-02-27T00:00:00.000Z"],
      ["Amber Autry", "2027-02-27T02:30:00.000Z"],
    ]);
    for (const e of events) expect(normalizedEventSchema.safeParse(e).success).toBe(true);
    expect(events[1]).toMatchObject({
      externalId: "1626466",
      url: "https://www.keswicktheatre.com/events/detail/1626466",
      description: "“Is It Friday Yet?!” Comedy Tour",
      categoryId: "comedy",
      venue: { name: "Keswick Theatre", city: "Glenside" },
      status: "scheduled",
    });
  });

  it("gives two shows on one night their own ids", () => {
    expect(new Set(events.map((e) => e.externalId)).size).toBe(4);
  });
});

describe("Penn Museum calendar", () => {
  const cards = fixture("penn-museum.html").split(/<div class="card\b/).slice(1);
  const read = (now: string) => cards.flatMap((c) => eventsFromPennCard(c, new Date(now)));
  const events = read("2026-12-23T12:00:00Z");

  it("reads exact dates, and skips vague dates, virtual events and restricted ones", () => {
    expect(events.map((e) => [e.title, e.startsAt.toISOString()])).toEqual([
      ["Kwanzaa Celebration", "2026-12-27T16:00:00.000Z"],
      ["Winter Break", "2026-12-29T15:00:00.000Z"],
      ["Winter Break", "2026-12-30T15:00:00.000Z"],
      ["Mind and Mood Recharge", "2027-01-06T22:00:00.000Z"],
      ["Junior Egyptologists", "2027-01-09T15:30:00.000Z"],
      ["Junior Egyptologists", "2027-01-09T19:00:00.000Z"],
    ]);
    for (const e of events) expect(normalizedEventSchema.safeParse(e).success).toBe(true);
  });

  it("marks free days, families and end times", () => {
    expect(events[0]).toMatchObject({ categoryId: "family", priceMin: 0, url: "https://www.penn.museum/calendar/1765/kwanzaa-celebration" });
    expect(events[0]!.endsAt?.toISOString()).toBe("2026-12-27T21:00:00.000Z");
    expect(events[1]).toMatchObject({ description: "Included with museum admission" });
    expect(events[1]!.priceMin).toBeUndefined();
    expect(events[4]!.endsAt).toBeUndefined();
  });

  it("keeps the year right after New Year, and drops a date whose weekday doesn't fit", () => {
    expect(read("2027-01-02T12:00:00Z").find((e) => e.title === "Mind and Mood Recharge")?.startsAt.getUTCFullYear()).toBe(2027);
    expect(read("2028-05-01T12:00:00Z").filter((e) => e.title === "Mind and Mood Recharge")).toEqual([]);
  });
});

describe("Schuylkill Center", () => {
  it("reads price ranges and drops a written-out line break", () => {
    const venue = PHILLY_JSONLD_VENUES.find((v) => v.name === "Schuylkill Center")!;
    const event = (price: string) =>
      normalizeJsonLdEvent({ "@type": "Event", name: "Sprouts", description: "&lt;p&gt;Nature play.&lt;/p&gt;\\n", startDate: "2027-01-05T09:30:00-05:00", offers: { price } }, venue.url, venue);
    expect(event("20 – 25")).toMatchObject({ priceMin: 20, priceMax: 25, categoryId: "family", description: "Nature play." });
    expect(event("$1,250.50")).toMatchObject({ priceMin: 1250.5, priceMax: 1250.5 });
    expect(event("0")).toMatchObject({ priceMin: 0, priceMax: 0 });
  });
});

describe("Scott Arboretum", () => {
  const venue = PHILLY_JSONLD_VENUES.find((v) => v.name === "Scott Arboretum")!;
  const events = eventsFromHtml(fixture("scott-arboretum.html"), venue.url, venue);

  it("leaves out online and members-only events", () => {
    expect(events.map((e) => [e.title, e.startsAt.toISOString(), e.categoryId])).toEqual([
      ["Nature Nook: Winter Session", "2027-01-15T15:00:00.000Z", "family"],
      ["Nature Nook: Winter Session", "2027-01-15T16:00:00.000Z", "family"],
      ["In-Person January Highlights Tour", "2027-01-17T17:30:00.000Z", "education-talks"],
      ["Winter Celebration: Beauty is Therapy", "2027-02-07T20:00:00.000Z", "education-talks"],
    ]);
    for (const e of events) expect(normalizedEventSchema.safeParse(e).success).toBe(true);
  });

  it("reads a price that is free for some, and free events", () => {
    expect(events[0]).toMatchObject({ priceMin: 0, priceMax: 55 });
    expect(events[2]).toMatchObject({ priceMin: 0, priceMax: 0 });
  });

  it("puts events at the garden, except those held elsewhere", () => {
    expect(events[0]!.venue).toMatchObject({ name: "Scott Arboretum", address: "500 College Ave", city: "Swarthmore", lat: 39.9061 });
    expect(events[3]!.venue).toMatchObject({ name: "The Inn at Swarthmore", address: "10 South Chester Rd", city: "Swarthmore" });
    expect(events[3]!.venue.lat).toBeUndefined();
  });
});

describe("Colonial Theatre", () => {
  const data = JSON.parse(fixture("colonial-theatre.json")) as { events: ColonialPost[]; films: ColonialPost[] };
  const list = "https://thecolonialtheatre.com/wp-json/wp/v2/events";
  const read = (posts: ColonialPost[], title: string) => posts.flatMap((p) => eventsFromColonialPost(p, list)).filter((e) => e.title.includes(title));

  it("reads the time out of the hand-written date, with or without a room", () => {
    expect(read(data.events, "Steel Pulse")[0]).toMatchObject({ categoryId: "music", startsAt: new Date("2027-04-11T00:00:00Z") });
    expect(read(data.events, "JOHNNYSWIM")[0]!.startsAt.toISOString()).toBe("2027-02-06T01:00:00.000Z");
    expect(read(data.events, "Pam Jenoff")[0]).toMatchObject({ categoryId: "education-talks", startsAt: new Date("2027-02-10T23:30:00Z") });
  });

  it("stores an event with no time as midnight, lasting the day", () => {
    const [e] = read(data.events, "Go to the Movies");
    expect(e!.startsAt.toISOString()).toBe("2027-01-30T05:00:00.000Z");
    expect(e!.endsAt?.toISOString()).toBe("2027-01-31T04:59:00.000Z");
  });

  it("keeps a festival as one event, and splits separate dates", () => {
    expect(read(data.events, "BLOBFEST")).toEqual([expect.objectContaining({ categoryId: "festivals-fairs", endsAt: new Date("2027-07-12T03:59:00Z") })]);
    expect(read(data.events, "Christmas Spectacular")).toHaveLength(2);
  });

  it("lists every date of a film", () => {
    const [solaris] = read(data.films, "Solaris");
    expect(normalizedEventSchema.safeParse(solaris).success).toBe(true);
    expect(solaris).toMatchObject({ title: "Solaris (1972)", categoryId: "film", description: "Directed by Andrei Tarkovsky. Science Fiction, 2h 47m" });
    expect(read(data.films, "Dune").length).toBeGreaterThan(3);
  });

  it("reads films back past the first page, last edited first, and says when there may be more", async () => {
    const old = { ...data.films[0]!, acf: { ...data.films[0]!.acf, film_showdates: [{ film_showdate: "20250101" }] } };
    const solaris = data.films.find((p) => p.title.rendered.includes("Solaris"))!;
    const urls: string[] = [];
    const unread: (string | undefined)[] = [];
    const json = async (url: string) => {
      urls.push(url);
      if (url.includes("/events?")) return [];
      return url.includes("&page=2&") ? [solaris, ...Array(99).fill(old)] : Array(100).fill(old);
    };
    const ctx = { http: { json }, now: new Date("2026-12-23T12:00:00Z"), log: () => {}, reportUnread: (url?: string) => unread.push(url) };
    const titles: string[] = [];
    for await (const e of colonialTheatre.fetchEvents({} as never, ctx as never)) titles.push(e.title);
    expect(titles).toEqual(["Solaris (1972)"]);
    expect(urls).toHaveLength(3);
    expect(urls.every((u) => u.includes("orderby=modified"))).toBe(true);
    expect(unread).toEqual(["https://thecolonialtheatre.com/wp-json/wp/v2/films"]);
  });
});
