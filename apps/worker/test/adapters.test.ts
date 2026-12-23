import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizedEventSchema } from "@event-discovery/db/types";
import { parseFreeLibraryRss } from "../src/adapters/free-library";
import { eventsFromHtml } from "../src/adapters/jsonld-venues";
import { extractCalendars, icalToEvents } from "../src/adapters/phila-calendars";
import { normalizeTicketmasterEvent, type TmEvent } from "../src/adapters/ticketmaster";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const valid = (e: unknown) => expect(normalizedEventSchema.safeParse(e).success).toBe(true);

describe("ticketmaster", () => {
  const events = (JSON.parse(fixture("ticketmaster.json"))._embedded.events as TmEvent[]).map(normalizeTicketmasterEvent);

  it("maps a normal event with venue coordinates, price and a 16:9 image", () => {
    const e = events[0]!;
    valid(e);
    expect(e).toMatchObject({
      externalId: "vvG1zZ9fake01",
      title: "Khruangbin: A LA SALA Tour",
      categoryId: "music",
      priceMin: 45.5,
      priceMax: 89.5,
      currency: "USD",
      imageUrl: "https://s1.ticketm.net/dam/a/2.jpg",
      status: "scheduled",
      description: "All ages. No refunds.",
      venue: { name: "The Fillmore Philadelphia", address: "29 E Allen St", lat: 39.9658, lng: -75.135, postalCode: "19125" },
    });
    expect(e.startsAt.toISOString()).toBe("2027-01-16T01:00:00.000Z");
  });

  it("drops parking add-ons and undated events", () => {
    expect(events[1]).toBeNull();
    expect(events[3]).toBeNull();
  });

  it("keeps a cancelled event with time TBA, dated at local midnight", () => {
    const e = events[2]!;
    valid(e);
    expect(e.status).toBe("cancelled");
    expect(e.categoryId).toBe("sports");
    // 2027-07-04 00:00 EDT
    expect(e.startsAt.toISOString()).toBe("2027-07-04T04:00:00.000Z");
    expect(e.venue.lat).toBeUndefined();
  });
});

describe("phila.gov calendars", () => {
  it("finds calendar ids and names in the list response, whatever its nesting", () => {
    const body = {
      data: [
        { calendar_id: "abc123@group.calendar.google.com", name: "Office of Special Events" },
        { owner: { email: "parks@phila.gov" }, title: "Parks & Recreation" },
        { calendar_id: "not-an-id", name: "Broken" },
      ],
    };
    expect(extractCalendars(body)).toEqual([{ id: "abc123@group.calendar.google.com", name: "Office of Special Events" }]);
  });

  const from = new Date("2026-12-19T15:00:00Z");
  const until = new Date("2027-03-01T00:00:00Z");
  const cal = { id: "x", name: "LOVE Park", defaultVenue: { name: "LOVE Park", address: "1599 John F Kennedy Blvd", lat: 39.9541, lng: -75.1653 } };
  const events = [...icalToEvents(fixture("city.ics"), cal, from, until)];
  const byTitle = (t: string) => events.filter((e) => e.title === t);

  it("reads LOCATION into venue parts and finds a link in the description", () => {
    const [tree] = byTitle("Holiday Tree Lighting");
    valid(tree);
    expect(tree!.venue).toMatchObject({ name: "City Hall", address: "1400 John F Kennedy Blvd", city: "Philadelphia", region: "PA", postalCode: "19107" });
    expect(tree!.venue.lat).toBeUndefined();
    expect(tree!.startsAt.toISOString()).toBe("2026-12-20T17:00:00.000Z");
    expect(tree!.url).toBe("https://www.phila.gov/events/tree");
  });

  it("expands weekly recurrences, honouring EXDATE and overrides", () => {
    const starts = events.filter((e) => e.title.startsWith("Ice Skating Night")).map((e) => [e.title, e.startsAt.toISOString()]);
    expect(starts).toEqual([
      ["Ice Skating Night", "2026-12-22T23:00:00.000Z"],
      ["Ice Skating Night (late start)", "2027-01-06T00:00:00.000Z"],
      ["Ice Skating Night", "2027-01-12T23:00:00.000Z"],
    ]);
    // Events with no LOCATION fall back to the calendar's venue, with its coordinates.
    expect(byTitle("Ice Skating Night")[0]!.venue).toMatchObject({ name: "LOVE Park", lat: 39.9541 });
    expect(new Set(events.map((e) => e.externalId)).size).toBe(events.length);
  });

  it("anchors all-day events at local midnight, marks cancellations, skips the past", () => {
    expect(byTitle("New Year's Eve Market")[0]!.startsAt.toISOString()).toBe("2026-12-31T05:00:00.000Z");
    expect(byTitle("Choir Performance")[0]!.status).toBe("cancelled");
    expect(byTitle("Last Year")).toHaveLength(0);
  });
});

describe("free library rss", () => {
  const events = parseFreeLibraryRss(fixture("free-library.xml"));

  it("splits the branch off the title and reads the local date and time", () => {
    expect(events).toHaveLength(4);
    events.forEach(valid);
    expect(events[0]).toMatchObject({
      externalId: "181622",
      title: "Chair Yoga with Lindsey",
      categoryId: "outdoors-fitness",
      venue: { name: "South Philadelphia Library", city: "Philadelphia", region: "PA" },
      imageUrl: "https://libwww.freelibrary.org/assets/images/calendar/events/2026/08/167469.jpg",
    });
    expect(events[0]!.startsAt.toISOString()).toBe("2026-12-19T15:00:00.000Z");
    expect(events[0]!.description).toBe("Chair Yoga is a form of yoga that uses a chair as the main prop versus a traditional mat.");
  });

  it("reads entities that lost their ampersand", () => {
    const xml = fixture("free-library.xml").replace("Chair Yoga is a form", "Spin Go#39;s yoga, bus #39; it is a form");
    expect(parseFreeLibraryRss(xml)[0]!.description).toMatch(/^Spin Go's yoga, bus #39; it is/);
  });

  it("keeps dashes that belong to the title", () => {
    expect(events[1]!.title).toBe("English Conversation Group - Intermediate+");
    expect(events[1]!.categoryId).toBe("education-talks");
    expect(events[2]).toMatchObject({ title: "Devon Rohana | Mister in the Stars", venue: { name: "Parkway Central Library" } });
    expect(events[2]!.description).toBe("Author talk & signing.");
    expect(events[2]!.startsAt.toISOString()).toBe("2027-01-12T21:00:00.000Z");
  });

  it("skips placeholder overnight times and categorises by title, not loose description words", () => {
    expect(events.find((e) => e.externalId === "185776")).toBeUndefined();
    expect(events[3]).toMatchObject({ title: "Fishtown Library Book Club", categoryId: "education-talks", description: "Families welcome. Discuss this month's book." });
  });
});

describe("json-ld venue pages", () => {
  const venue = {
    name: "Underground Arts", url: "https://www.undergroundarts.org/", address: "1200 Callowhill St", lat: 39.9603, lng: -75.158, defaultCategoryId: "music" as const,
  };
  const events = eventsFromHtml(fixture("venue.html"), venue.url, venue);

  it("reads Event nodes from @graph and arrays, skipping bad JSON and dateless events", () => {
    expect(events.map((e) => e.title)).toEqual(["Low Cut Connie", "Drag Brunch", "Vinyl Market", "Grunge Night: Class of '91"]);
    events.forEach(valid);
  });

  it("maps place, offers, status and resolves relative URLs", () => {
    const [lcc, brunch] = events;
    expect(lcc).toMatchObject({
      externalId: "https://www.undergroundarts.org/events/low-cut-connie/",
      url: "https://www.undergroundarts.org/events/low-cut-connie/",
      categoryId: "music",
      description: "Philly rock and roll.",
      priceMin: 25,
      priceMax: 30,
      currency: "USD",
      imageUrl: "https://www.undergroundarts.org/img/lcc.jpg",
      venue: { name: "Underground Arts", address: "1200 Callowhill St", postalCode: "19123", lat: 39.9603, lng: -75.158 },
    });
    expect(lcc!.startsAt.toISOString()).toBe("2027-01-10T01:00:00.000Z");
    // No offset in startDate: read as Philadelphia time. Location given as a bare string.
    expect(brunch!.startsAt.toISOString()).toBe("2027-01-10T16:00:00.000Z");
    // A bare room name stays at the venue.
    expect(brunch).toMatchObject({ status: "cancelled", venue: { name: "Underground Arts", address: "1200 Callowhill St", lat: 39.9603 } });
    expect(brunch!.externalId).toMatch(/^https:\/\/www\.undergroundarts\.org\/#[0-9a-f]{16}$/);
  });

  it("doesn't give an off-site event the venue's address, and falls back to the venue's category", () => {
    const vinyl = events[2]!;
    expect(vinyl.venue).toEqual({ name: "Russo Music", address: "1989 Arena Dr, Hamilton, NJ", city: undefined, region: undefined, postalCode: undefined });
    const grunge = events[3]!;
    expect(grunge.categoryId).toBe("music");
    expect(grunge.venue).toMatchObject({ name: "Underground Arts", lat: 39.9603 });
  });
});
