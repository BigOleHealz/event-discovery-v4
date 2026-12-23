import { describe, expect, it } from "vitest";
import { parseLocationText } from "../src/lib/address";
import { parseRobots } from "../src/lib/robots";
import { cleanUrl, excerpt, normalizeTitle, titleSimilarity } from "../src/lib/text";
import { parseLocalIso, parseUsDateTime, zonedTimeToUtc } from "../src/lib/time";
import { categorizeByRules } from "../src/pipeline/categorize";
import { distanceKm, inServiceArea } from "../src/pipeline/geocode";

describe("time", () => {
  it("converts Philadelphia wall-clock time in winter and summer", () => {
    expect(zonedTimeToUtc(2026, 12, 19, 20).toISOString()).toBe("2026-12-20T01:00:00.000Z");
    expect(zonedTimeToUtc(2027, 7, 4, 21, 30).toISOString()).toBe("2027-07-05T01:30:00.000Z");
  });
  it("reads ISO strings with and without an offset", () => {
    expect(parseLocalIso("2027-01-09T20:00:00-05:00")!.toISOString()).toBe("2027-01-10T01:00:00.000Z");
    expect(parseLocalIso("2027-01-09T20:00:00Z")!.toISOString()).toBe("2027-01-09T20:00:00.000Z");
    expect(parseLocalIso("2027-06-01T19:00")!.toISOString()).toBe("2027-06-01T23:00:00.000Z");
    expect(parseLocalIso("2027-06-01")!.toISOString()).toBe("2027-06-01T04:00:00.000Z");
    expect(parseLocalIso("next tuesday")).toBeNull();
  });
  it("reads US dates with A.M./P.M. times", () => {
    expect(parseUsDateTime("12/19/26", "10:00 A.M.")!.toISOString()).toBe("2026-12-19T15:00:00.000Z");
    expect(parseUsDateTime("1/2/2027", "12:30 P.M.")!.toISOString()).toBe("2027-01-02T17:30:00.000Z");
    expect(parseUsDateTime("1/2/2027", "12:00 A.M.")!.toISOString()).toBe("2027-01-02T05:00:00.000Z");
  });
});

describe("titles", () => {
  it("matches the same show listed differently", () => {
    expect(titleSimilarity("Khruangbin", "Khruangbin: A LA SALA Tour 2027")).toBe(1);
    expect(titleSimilarity("Philadelphia Flyers vs. Boston Bruins", "Flyers vs Bruins")).toBe(1);
    expect(titleSimilarity("Low Cut Connie", "Indie rock triple bill")).toBe(0);
    expect(titleSimilarity("T-Pain", "TPain w/ support")).toBe(1);
    expect(titleSimilarity("An Evening with Augustana", "Augustana with special guest Formas Quartet")).toBe(1);
  });
  it("tells apart shows that only share their wording", () => {
    expect(titleSimilarity("Special Event: Tommy Armstrong", "Special Event: Tommy Brennan")).toBeLessThan(0.6);
  });
  it("normalises accents, case and punctuation", () => {
    expect(normalizeTitle("Café Français: Live!")).toBe("cafe francais");
  });
  it("cuts long descriptions to a short excerpt", () => {
    const long = `${"Word ".repeat(100)}end.`;
    const out = excerpt(long, 50)!;
    expect(out.length).toBeLessThanOrEqual(51);
    expect(out.endsWith("…")).toBe(true);
    expect(excerpt("<p>Short &amp; sweet.</p>")).toBe("Short & sweet.");
  });
  it("accepts only http(s) URLs and fixes backslashes", () => {
    expect(cleanUrl("javascript:alert(1)")).toBeUndefined();
    expect(cleanUrl("/a/b", "https://x.org/c")).toBe("https://x.org/a/b");
    expect(cleanUrl("https://x.org/a\\b.jpg")).toBe("https://x.org/a/b.jpg");
    // As the city calendars give them, with the ampersands still escaped.
    expect(cleanUrl("https://www.google.com/url?q=https://x.org/a?b%3D1&amp;sa=D&amp;usg=z")).toBe("https://x.org/a?b=1");
    expect(cleanUrl("https://www.google.com/url?q=javascript:alert(1)")).toMatch(/^https:/);
  });
});

describe("locations", () => {
  it("splits Google Calendar locations", () => {
    expect(parseLocationText("LOVE Park, 1599 John F Kennedy Blvd, Philadelphia, PA 19102, USA")).toEqual({
      name: "LOVE Park", address: "1599 John F Kennedy Blvd", city: "Philadelphia", region: "PA", postalCode: "19102",
    });
    expect(parseLocationText("1500 Market St, Philadelphia, PA")).toEqual({
      name: "1500 Market St", address: "1500 Market St", city: "Philadelphia", region: "PA", postalCode: undefined,
    });
    expect(parseLocationText("Dilworth Park")).toEqual({ name: "Dilworth Park", address: undefined, city: undefined, region: undefined, postalCode: undefined });
  });
  it("keeps geocodes inside the Philadelphia area", () => {
    expect(inServiceArea(39.9603, -75.158)).toBe(true);
    expect(inServiceArea(37.5407, -77.436)).toBe(false); // Richmond, VA
    expect(Math.round(distanceKm(39.9526, -75.1652, 40.7128, -74.006))).toBe(130);
  });
});

describe("robots.txt", () => {
  const allowed = parseRobots(
    `User-agent: *\nDisallow: /admin\nDisallow: /*?print=\nAllow: /admin/public\n\nUser-agent: EventDiscoveryBot\nDisallow: /private$\n`,
    "EventDiscoveryBot/0.1 (event listings)",
  );
  it("uses the group for our agent when there is one", () => {
    expect(allowed("/admin")).toBe(true); // our group doesn't block /admin
    expect(allowed("/private")).toBe(false);
    expect(allowed("/private/x")).toBe(true);
  });
  it("falls back to * with longest match and wildcards", () => {
    const star = parseRobots(`User-agent: *\nDisallow: /admin\nDisallow: /*?print=\nAllow: /admin/public\n`, "OtherBot");
    expect(star("/admin/x")).toBe(false);
    expect(star("/admin/public/y")).toBe(true);
    expect(star("/events?print=1")).toBe(false);
    expect(star("/events")).toBe(true);
  });
});

describe("keyword categories", () => {
  it.each([
    ["Stand-Up Showcase", "comedy"],
    ["Toddler Storytime", "family"],
    ["Philadelphia Flyers vs. Boston Bruins", "sports"],
    ["Beer Tasting at the Brewery", "food-drink"],
    ["Author Talk: New Fiction", "education-talks"],
    ["Late Night Techno with DJ Sets", "nightlife"],
    ["Ice Skating Night", "outdoors-fitness"],
    ["Christmas Village", "festivals-fairs"],
    ["2026 Audubon Christmas Bird Count", "outdoors-fitness"],
    ["After School Adventures", "family"],
  ])("%s → %s", (title, category) => {
    expect(categorizeByRules(title)).toBe(category);
  });
  it("returns undefined when nothing matches", () => {
    expect(categorizeByRules("Low Cut Connie")).toBeUndefined();
  });
});

describe("robots.txt Crawl-delay", () => {
  it("reads a delay set before any User-agent line, and one in our group", () => {
    expect(parseRobots("Crawl-delay: 10\n\nUser-agent: *\nDisallow:\n", "EventDiscoveryBot/0.1").crawlDelaySeconds).toBe(10);
    expect(parseRobots("User-agent: EventDiscoveryBot\nCrawl-delay: 5\n\nUser-agent: *\nCrawl-delay: 30\n", "EventDiscoveryBot/0.1").crawlDelaySeconds).toBe(5);
    expect(parseRobots("User-agent: *\nDisallow: /x\n", "EventDiscoveryBot/0.1").crawlDelaySeconds).toBeUndefined();
  });
});
