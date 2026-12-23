import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizedEventSchema } from "@event-discovery/db/types";
import { ADAPTERS } from "../src/adapters";
import { uniqueByPerformance } from "../src/adapters/jsonld-venues";
import { fromExtracted } from "../src/adapters/rendered-venues";
import { PageRenderer } from "../src/lib/browser";
import { createHttpClient } from "../src/lib/http";
import { extractEventsWithLlm } from "../src/pipeline/extract";
import { ENSEMBLE_ARTS } from "../src/sources/philly-rendered";

const venue = {
  name: "Union Transfer", url: "https://utphilly.com/", address: "1026 Spring Garden St", lat: 39.9617, lng: -75.1549, defaultCategoryId: "music" as const,
};

describe("LLM-extracted events", () => {
  const base = {
    end: null, url: null, venueName: null, address: null, priceMin: null, priceMax: null, soldOutOrCancelled: "no" as const, description: null,
  };

  it("maps an extracted event at the venue, reading local time", () => {
    const e = fromExtracted("axs-venues", { ...base, title: "Japanese Breakfast", start: "2027-02-12T20:00", url: "/events/jb", priceMin: 35, priceMax: 40 }, venue.url, venue)!;
    expect(normalizedEventSchema.safeParse(e).success).toBe(true);
    expect(e).toMatchObject({
      sourceId: "axs-venues",
      externalId: "https://utphilly.com/events/jb",
      categoryId: "music",
      priceMin: 35,
      priceMax: 40,
      venue: { name: "Union Transfer", lat: 39.9617 },
    });
    expect(e.startsAt.toISOString()).toBe("2027-02-13T01:00:00.000Z");
  });

  it("places a presenter's events in the right hall", () => {
    const ensemble = ENSEMBLE_ARTS[0]!;
    const e = fromExtracted("ensemble-arts", { ...base, title: "The Nutcracker", start: "2026-12-20T14:00", venueName: "Academy of Music" }, ensemble.url, ensemble)!;
    expect(e.venue).toMatchObject({ name: "Academy of Music", address: "240 S Broad St" });
    const k = fromExtracted("ensemble-arts", { ...base, title: "Organ Day", start: "2026-12-21", venueName: "Marian Anderson Hall, Kimmel Center" }, ensemble.url, ensemble)!;
    expect(k.venue).toMatchObject({ name: "Kimmel Center", lat: 39.9465 });
    expect(k.categoryId).toBe("arts-theatre");
  });

  it("keeps each performance of a show that links to one page", () => {
    const show = (start: string) => fromExtracted("ensemble-arts", { ...base, title: "Phantom of the Opera", start, url: "/shows/phantom" }, venue.url, venue)!;
    const events = uniqueByPerformance([show("2027-01-09T19:30"), show("2027-01-10T13:30"), show("2027-01-10T13:30")]);
    expect(events.map((e) => e.externalId)).toEqual([
      "https://utphilly.com/shows/phantom#2027-01-10T00:30:00.000Z",
      "https://utphilly.com/shows/phantom#2027-01-10T18:30:00.000Z",
    ]);
    expect(uniqueByPerformance([show("2027-01-09T19:30")])[0]!.externalId).toBe("https://utphilly.com/shows/phantom");
  });

  it("rejects unparseable dates", () => {
    expect(fromExtracted("axs-venues", { ...base, title: "X", start: "Friday" }, venue.url, venue)).toBeNull();
  });

  it("drops events whose titles aren't on the page", async () => {
    const fake = {
      messages: {
        parse: async () => ({
          stop_reason: "end_turn",
          parsed_output: {
            events: [
              { ...base, title: "Japanese Breakfast", start: "2027-02-12T20:00" },
              { ...base, title: "Completely Invented Band", start: "2027-02-13T20:00" },
            ],
          },
        }),
      },
    };
    const out = await extractEventsWithLlm(
      { pageUrl: venue.url, venueName: venue.name, text: "Fri Feb 12 [Japanese Breakfast](https://utphilly.com/events/jb) 8 PM", today: new Date() },
      fake as never,
    );
    expect(out!.map((e) => e.title)).toEqual(["Japanese Breakfast"]);
  });

  it("returns null without credentials", async () => {
    const key = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    expect(await extractEventsWithLlm({ pageUrl: "x", venueName: "y", text: "z", today: new Date() })).toBeNull();
    if (key) process.env.ANTHROPIC_API_KEY = key;
  });
});

/** Needs a Chromium for Playwright (`pnpm exec playwright install chromium`). Set RUN_BROWSER_TESTS=1 to run. */
describe.skipIf(!process.env.RUN_BROWSER_TESTS)("headless rendering", () => {
  let server: Server;
  let base: string;
  const renderer = new PageRenderer(createHttpClient({ minIntervalMs: 0 }));

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/robots.txt") {
        res.writeHead(200, { "content-type": "text/plain" }).end("User-agent: *\nDisallow: /private\n");
        return;
      }
      res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><html><body>
        <nav>Home | Tickets</nav>
        <main><div id="list">Loading…</div><button id="more" style="display:none">More</button></main>
        <script>
          setTimeout(() => {
            document.getElementById("list").innerHTML = '<h3><a href="/e/1">Snail Mail</a></h3><time datetime="2027-03-01T20:00">Mon Mar 1, 8pm</time>';
            const ld = document.createElement("script");
            ld.type = "application/ld+json";
            ld.textContent = JSON.stringify({ "@type": "MusicEvent", name: "Snail Mail", startDate: "2027-03-01T20:00", url: "/e/1" });
            document.head.appendChild(ld);
            const more = document.getElementById("more");
            more.style.display = "block";
            more.onclick = () => { document.getElementById("list").insertAdjacentHTML("beforeend", '<h3>Waxahatchee</h3>'); more.remove(); };
          }, 300);
        </script></body></html>`);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await renderer.close();
    server.close();
  });

  it("runs the page's JavaScript, clicks load-more, and keeps links in the text", async () => {
    const page = await renderer.render(`${base}/events`, { waitFor: "#list h3", loadMore: "#more" });
    expect(page.html).toContain("application/ld+json");
    expect(page.text).toContain(`[Snail Mail](${base}/e/1)`);
    expect(page.text).toContain("(2027-03-01T20:00)");
    expect(page.text).toContain("Waxahatchee");
    expect(page.text).not.toContain("Home | Tickets");
  }, 60_000);

  it("honours robots.txt", async () => {
    await expect(renderer.render(`${base}/private/x`)).rejects.toThrow(/robots/);
  });
});

it("leaves out sites whose terms forbid automated access", () => {
  expect(Object.keys(ADAPTERS)).toContain("rendered-venues");
  expect(Object.keys(ADAPTERS)).not.toContain("ensemble-arts");
});
