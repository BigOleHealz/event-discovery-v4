# Ingestion worker

Pulls upcoming Philadelphia events from the enabled sources, places them on the map and stores them.
Runs every day on GitHub Actions (`.github/workflows/import.yml`, see [the daily import](../../docs/daily-import.md)),
never on Vercel.

```bash
pnpm worker                              # every enabled source that has an adapter
pnpm worker --source ticketmaster        # one source (repeatable)
pnpm worker --dry-run --source free-library   # fetch and print, write nothing
pnpm worker --days 30                    # how far ahead to ingest (default 90)
```

The run ends with a table per source and exits non-zero when a source fails or returns no
upcoming events, so the workflow's failure alert is also the "a source went quiet" alert.
The "venues with 0" column names single venues that gave nothing while the rest of their source worked.
Each run also records `last_run_at`, `last_status` and `last_event_count` on the `sources` row.

## Sources

| Source id | Adapter | Needs |
| --- | --- | --- |
| `ticketmaster` | Discovery API, 20 miles around City Hall, 90 days ahead, in 7-day windows | `TICKETMASTER_API_KEY` (skipped without it) |
| `phila-gov-calendars` | Reads the city's consumer-facing public Google Calendars (Special Events, Parks & Rec, LOVE Park, the Oval, Ring It On, Juneteenth, Black History Month; list in the adapter) as iCal and expands repeats. `config.discover: true` re-lists them from api.phila.gov, which refuses some cloud IPs | nothing |
| `free-library` | Free Library RSS feeds: one per library (54), plus author events, films, performances, lectures and two departments of Parkway Central. Each holds about ten events. Desk services and online programs are left out | nothing |
| `jsonld-venues` | Reads schema.org `Event` JSON-LD from venue pages in `src/sources/philly-venues.ts`: Underground Arts, MilkBoy, Ardmore Music Hall, the Schuylkill Center and the Scott Arboretum from their list pages; Chris' Jazz Cafe, Helium (SeatEngine sites) and the Wilma (one TheaterEvent per performance) by following each event's page (`detailLinks`) | nothing |
| `etix-venues` | Rockhouse WordPress venues (Johnny Brenda's, Kung Fu Necktie): same crawler, following event pages, which carry the JSON-LD | nothing |
| `axs-venues` | AEG Presents venues (Union Transfer, Franklin Music Hall): the public `events.json` their own calendar pages load (`src/sources/philly-aeg.ts`). The Keswick Theatre has no such file, so its list page is read instead (`format: "html"`) | nothing |
| `city-winery` | The public JSON API City Winery's events page loads (schema.org Events, one per set) | nothing |
| `penn-museum` | The museum's calendar pages (HTML). Reads events with exact dates; skips "select dates" listings, virtual events and those only for Penn students or teachers | nothing |
| `colonial-theatre` | The public WordPress data the theatre's own calendar page loads: concerts, talks and films. Films have dates but no times, because the ticketing feed with their times refuses crawlers | nothing |
| `rendered-venues` | PhilaMOCA, from the plain HTML of its home page (`src/adapters/philamoca.ts`). Also the Arden (follows its production pages) and the Suzanne Roberts Theatre's events page, which are rendered in headless Chromium and read by Claude (Haiku 5.5) unless they have JSON-LD (`src/sources/philly-rendered.ts`) | PhilaMOCA: nothing. The others: Chromium; `ANTHROPIC_API_KEY` |

The HTTP client honours robots.txt `Disallow` and `Crawl-delay` (capped at 60 s) for crawled pages.
Brooklyn Bowl and Walnut Street Theatre sell through Ticketmaster and rate-limit crawlers, so they
should come from the `ticketmaster` source (not yet checked: no key). World Cafe Live's site serves an expired TLS certificate.

Before adding a venue, look for the cheapest exact source first: JSON-LD on the list page, then on
event pages, then the JSON the page itself loads (browser network tab), and only then rendering
plus Claude. Music venues set `ruleCategories` so band names ("Cannibal Kids") don't trip the
keyword rules.

Eventbrite, DICE, Luma and Visit Philadelphia have no adapter on purpose, pending a decision on their terms.
Ensemble Arts (Kimmel Center) has one that is not registered: their terms forbid automated access, so ask first
([#105](https://github.com/BigOleHealz/event-discovery-v4/issues/105)).
To turn a source off, set `enabled = false` on its `sources` row. Adapter settings (feeds, calendar
patterns, venue list, search radius) can be overridden per deploy through `sources.config`; see the
`*Config` type at the top of each adapter.

## Pipeline

1. **Fetch and normalise** (`src/adapters/*`). Adapters only produce `NormalizedEvent`s.
2. **Validate** against `normalizedEventSchema` and keep events still running or starting within the window.
3. **Categorise**: the source's own category, then keyword rules (`src/pipeline/categorize.ts`), then
   Claude Haiku 5.5 in batches of 25 for the rest, then `other`.
4. **Place**: find or create the venue. The `venues` table is the geocode cache: a venue is geocoded once
   (Google Geocoding, results more than 60 km from City Hall are rejected), and a failed lookup isn't
   retried for 30 days. Events with no coordinates are skipped. A run stops looking places up after
   `GEOCODE_MAX_PER_RUN` (200) or when Google's daily limit is reached, and the next run carries on.
5. **Dedupe and upsert** (`src/pipeline/store.ts`, rules in `src/pipeline/match.ts`): same
   `(source, externalId)` → update; otherwise an event from another source at the same place (250 m, or the
   same venue name within 2 km), within 60 minutes and with a similar title → merge; otherwise insert.
   A start at midnight means the time isn't known, so only the date has to match. When a listing could be
   either the early or the late show, it isn't merged until a later run makes it clear. If an update shows
   that two stored events are one, they are combined: RSVPs, invites and source links move to the one people
   have used most, and the other is deleted.
   When sources overlap, the higher-priority one owns the fields (Ticketmaster, then venue sites, then
   city and library feeds) and the others only fill gaps.
   Each source's artists are stored in `event_artists` at the same time (`src/pipeline/artists.ts`), for "You like X" in
   "For you". They come from the performers the source names and, for music, from the title. A tribute never counts as the
   artist it honours, and an unclear title matches nobody.
   Listings already stored exactly as given skip all this: `src/pipeline/unchanged.ts` marks them as seen in one
   statement, because the full upsert takes about 0.5 to 1 s per event from GitHub's runners.
6. **Hide what was removed** (`src/pipeline/unlist.ts`), once after all sources: an upcoming event becomes
   `unlisted` when none of its sources has listed it for more than 3 days. It keeps its RSVPs and invites, and
   returns when a source lists it again. An event stays when any of its sources failed, was skipped, is switched off
   or wasn't part of this run, or when its page couldn't be read (`ctx.reportUnread`). It also stays unless the source
   still lists a later event at the same venue, and at least as many events there as are missing, because
   a shortened list looks just like removed events. The Free Library's feeds hold about ten events each, so
   library events are never hidden.

**Rendered pages.** The browser skips images, fonts and media, waits for the network to settle, and
can wait for a selector or click a "load more" button (`waitFor`, `loadMore` on the venue entry). The
page text sent to Claude keeps links as `[text](url)`; extracted events whose titles aren't on the page
are dropped. We chose our own extraction call over Stagehand: these are list pages that need no
clicking, so Stagehand's act/observe isn't needed, and this avoids a second browser driver.
Locally, set `CHROMIUM_EXECUTABLE_PATH` if Playwright's own Chromium isn't installed.

Crawled and rendered pages honour robots.txt. Every host is rate-limited (1 request/second by default,
4/second for Ticketmaster's 5/second limit) and requests carry an honest user agent. Descriptions are
cut to a short excerpt, not stored in full.

## Tests

`pnpm --filter @event-discovery/worker test`. Parser tests run on fixtures in `test/fixtures`.
`test/store.test.ts` needs `DATABASE_URL` pointing at a migrated and seeded database (CI provides one)
and is skipped otherwise. The headless-browser tests in `test/rendered.test.ts` run with
`RUN_BROWSER_TESTS=1` and a Chromium.
