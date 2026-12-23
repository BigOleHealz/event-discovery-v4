import { describe, expect, it } from "vitest";
import { matchKeywords, queryWords, withinTypos, type SearchableEvent } from "./keywords";

const ev = (title: string, venueName: string | null = null, description: string | null = null, categoryId = "other"): SearchableEvent => ({
  title,
  venueName,
  description,
  categoryId,
});
const events = [
  ev("Holiday Market", "City Hall", "Food, crafts and a jazz trio"),
  ev("Beyoncé Tribute", "The Fillmore Philadelphia", null, "music"),
  ev("Jazz Night", "Chris' Jazz Cafe", null, "music"),
  ev("Hadestown", "Forrest Theatre", "A musical", "arts-theatre"),
  ev("Improv Jam", "Good Good", null, "comedy"),
  ev("New Year 2027", "Penn's Landing", "Read the article"),
  ev("House Party", "Underground Arts", null, "nightlife"),
  ev("Horse Show", "Dixon Meadow", null, "outdoors-fitness"),
];
const find = (q: string) => matchKeywords(events, q).map((e) => e.title);

describe("matchKeywords", () => {
  it("finds titles, venues, categories and descriptions, names first", () => {
    expect(find("jazz")).toEqual(["Jazz Night", "Holiday Market"]);
    expect(find("fillmore")).toEqual(["Beyoncé Tribute"]);
    expect(find("comedy")).toEqual(["Improv Jam"]);
  });
  it("ignores case, accents, punctuation, plurals and theatre spelling", () => {
    expect(find("BEYONCE")).toEqual(["Beyoncé Tribute"]);
    expect(find("penns landing")).toEqual(["New Year 2027"]);
    expect(find("markets")).toEqual(["Holiday Market"]);
    expect(find("theater")).toEqual(["Hadestown"]);
  });
  it("needs every word, wherever each one is, and skips filler words", () => {
    expect(find("jazz at the city hall")).toEqual(["Holiday Market"]);
    expect(find("jazz fillmore")).toEqual([]);
    expect(queryWords("The")).toEqual(["the"]);
  });
  it("accepts typos when nothing matches as typed", () => {
    expect(find("filmore")).toEqual(["Beyoncé Tribute"]);
    expect(find("comdey")).toEqual(["Improv Jam"]);
    expect(find("hadestwon")).toEqual(["Hadestown"]);
  });
  it("doesn't add close spellings when the word exists", () => {
    expect(find("house")).toEqual(["House Party"]);
    expect(find("horse")).toEqual(["Horse Show"]);
  });
  it("never guesses at numbers or short words", () => {
    expect(find("20266")).toEqual([]);
    expect(find("2026")).toEqual([]);
    expect(find("jaxx")).toEqual([]);
  });
  it("matches the start of a word in names, not in descriptions", () => {
    expect(find("under")).toEqual(["House Party"]);
    expect(find("art")).toEqual(["House Party", "Hadestown"]);
  });
  it("finds nothing for a search with no letters", () => {
    expect(find("!!!")).toEqual([]);
  });
});

describe("withinTypos", () => {
  it("counts a swap of neighbours as one", () => {
    expect(withinTypos("comdey", "comedy", 1)).toBe(true);
    expect(withinTypos("comedy", "come", 1)).toBe(false);
    expect(withinTypos("kitten", "sitting", 2)).toBe(false);
  });
});
