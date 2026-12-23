import { describe, expect, it } from "vitest";
import { freeLibrary, freeLibraryCategory, parseFreeLibraryRss } from "../src/adapters/free-library";
import type { AdapterContext } from "../src/adapters/types";

const item = (id: number, title: string, date = "01/09/27", time = "10:00 A.M.") =>
  `<item><title>${date}: ${title}</title><link>https://libwww.freelibrary.org/calendar/event/${id}</link><startdate>${date}</startdate><starttime>${time}</starttime></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss><channel><title>x</title>${items.join("")}</channel></rss>`;

/** Runs the adapter against made-up feeds. `answer` gets the feed's `location`, or null for the citywide ones. */
async function run(answer: (location: string | null, url: string) => string) {
  const asked: string[] = [];
  const quiet: string[] = [];
  const ctx = {
    signal: new AbortController().signal, now: new Date(), until: new Date(), log: () => {}, reportUnread: () => {},
    reportVenue: (name: string, n: number) => void (n === 0 && quiet.push(name)),
    http: {
      text: async (url: string) => {
        asked.push(url);
        return answer(new URL(url).searchParams.get("location"), url);
      },
    },
  } as unknown as AdapterContext;
  const events = [];
  for await (const e of freeLibrary.fetchEvents({ id: "free-library", name: "", baseUrl: null, config: {} }, ctx)) events.push(e);
  return { events, asked, quiet };
}

describe("free library branches", () => {
  it("reads one feed per library and keeps an event listed twice once", async () => {
    const { events, asked } = await run((location) =>
      location === "CHH" ? feed(item(1, "Build It Club - Chestnut Hill Library"), item(2, "Build It Club - Chestnut Hill Library")) : feed(item(1, "Build It Club - Chestnut Hill Library")),
    );
    expect(events.map((e) => e.externalId)).toEqual(["1"]);
    expect(asked.filter((u) => u.includes("location=")).length).toBeGreaterThan(50);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it("carries on past one broken feed", async () => {
    const { events } = await run((location) => {
      if (location === "AND") throw new Error("HTTP 500");
      return feed(item(location === "WYO" ? 2 : 1, "Yoga - Wyoming Library", location === "WYO" ? "01/10/27" : undefined));
    });
    expect(events).toHaveLength(2);
  });

  it("stops asking when the site goes down, keeps what it has and says so", async () => {
    const { events, asked, quiet } = await run((location) => {
      if (location) throw new Error("HTTP 503");
      return feed(item(1, "Yoga - Wyoming Library"));
    });
    expect(events).toHaveLength(1);
    expect(asked.filter((u) => u.includes("location="))).toHaveLength(3);
    expect(quiet).toHaveLength(1);
    await expect(run(() => { throw new Error("HTTP 503"); })).rejects.toThrow("503");
  });
});

describe("free library titles", () => {
  const read = (title: string) => parseFreeLibraryRss(feed(item(1, title)))[0];

  it("marks cancelled events and tidies the title", () => {
    expect(read("**CANCELLED** - Sew What?! Evening Sewcial - Parkway Central Library")).toMatchObject({ title: "Sew What?! Evening Sewcial", status: "cancelled" });
    expect(read("CANCELED---Chair Yoga with Janet - Thomas F. Donatucci, Sr. Library")).toMatchObject({
      title: "Chair Yoga with Janet", status: "cancelled", venue: { name: "Thomas F. Donatucci, Sr. Library" },
    });
    expect(read("Chair Yoga - Whitman Library")!.status).toBe("scheduled");
  });

  it("puts back the & the feed drops", () => {
    expect(read("Storytime  Playgroup - Haddington Library")!.title).toBe("Storytime & Playgroup");
  });

  it("places an event held somewhere else", () => {
    const e = read("Kids Can Cook! with Ms. Keisha: at Martin Luther King Recreation Center - Cecil B. Moore Library")!;
    expect(e).toMatchObject({ title: "Kids Can Cook! with Ms. Keisha", venue: { name: "Martin Luther King Recreation Center" } });
    expect(read("Yoga at the Library - Ogontz Library")).toMatchObject({ title: "Yoga at the Library", venue: { name: "Ogontz Library" } });
  });

  it("leaves out desk services and online programs", () => {
    for (const t of ["Social Services at the Library with a Social Worker", "PA CareerLink Job Search Assistance", "Meditation Club for Adults (Virtual)", "Computer Skills for Beginners - Closed Session"]) {
      expect(read(`${t} - Whitman Library`)).toBeUndefined();
    }
  });

  it("sorts programs by title", () => {
    const cases = {
      "Twilight Tales Family Story Time": "family",
      "Construction Club": "family",
      "Storytime for Adults": "education-talks",
      "Mah Jongg Club": "community",
      "Puzzle Club for Adults and Teens": "community",
      "Family Movie Matinee": "film",
      "Walking Wednesdays": "outdoors-fitness",
      "Edible Alphabet: Learn English Through Cooking": "food-drink",
      "End of Year Talent Show": "arts-theatre",
      "Beginner English": "education-talks",
    };
    for (const [title, category] of Object.entries(cases)) expect([title, freeLibraryCategory(title)]).toEqual([title, category]);
  });
});
