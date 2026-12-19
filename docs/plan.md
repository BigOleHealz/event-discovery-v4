# Event Discovery: build plan

Dec 19, 2026 · @bigolehealz

## Goal and v1 scope

Build a web app that opens a map centred on your location and shows real upcoming events near you as colour-coded pins, filterable by category, date, time and distance. v1 ships in four steps (below); personal recommendations and Spotify come after v1 because they need usage data and an API approval you can’t control.

**In v1**

- Map defaults to your current location (browser geolocation, falls back to a typed city).
- Pins colour-coded by category; one category list (type and category are the same thing).
- Filters: category, date range, time of day, distance from you or a chosen point.
- Click a pin to see title, time, venue, short description, price if known, and a link to the source.
- Sign in with Google.
- Invite friends by email or SMS, to the app or to a specific event, with a unique tracked link per invite.
- Your stats: invites sent, invites accepted, and how many people you brought to each event (counted when an invitee taps “I’m going”).

**After v1**

- Recommendations from your saves, RSVPs and clicks.
- Spotify link to surface concerts by artists you listen to.

One honest limit: “brought to an event” can only count self-reported RSVPs through your link. The app can’t know who physically showed up unless you add check-in or ticket data later.

## Recommended stack

One TypeScript codebase, one Postgres database with PostGIS for “events within X km” queries, and a separate scheduled worker that pulls events in. Every piece below has a free or cheap tier for a side project.

| Layer | Pick | Why |
| --- | --- | --- |
| App | Next.js (TypeScript) | One repo for the map UI and the API routes; first-class on Vercel |
| Local dev | Docker Compose running Postgres + PostGIS, `next dev` for the app | Whole stack runs on your laptop with seeded test events |
| Web hosting | Vercel | Your choice; preview deploy per pull request |
| Database | Postgres + PostGIS on Neon (Vercel Marketplace), via Drizzle ORM | Neon supports PostGIS and plugs into Vercel env vars; fast radius queries for the map |
| Sign-in | Auth.js with the Google provider | “Sign in with Google” (works for any Google account, Gmail included) |
| Map | Google Maps JavaScript API, Advanced Markers + marker clustering | You asked for it; clustering keeps dense areas readable |
| Geocoding | Google Geocoding API | Turns scraped venue addresses into coordinates |
| Ingestion worker | Separate Node worker on a Render cron job, writing to the same database | Vercel functions have tight time and size limits that headless browsers blow through |
| Page extraction | Official APIs, then schema.org JSON-LD, then Playwright + Stagehand LLM extract | Cheapest and most stable source first |
| Email | Resend | Simple API, free tier, good deliverability |
| SMS | Phone share sheet in v1, Twilio later | See Risks: app-sent SMS needs carrier registration |

On Stagehand: it is a good fit for pages with no structured data and changing layouts, because it extracts by instruction instead of brittle CSS selectors. It costs an LLM call per page, so it should be the last resort after an official API or JSON-LD, not the default.

## Event data sources

Use official APIs as the backbone and scrape only to fill gaps. Scraping is the most fragile and legally grey part of this project, so the plan treats it as a supplement, not the foundation.

| Source | Access | Notes |
| --- | --- | --- |
| [Ticketmaster Discovery API](https://developer.ticketmaster.com/products-and-docs/apis/getting-started/) | Free key | 5,000 calls/day, 5 requests/second by default. Concerts, sports, theatre. Best first source. |
| SeatGeek API | Apply for a key | Similar coverage to Ticketmaster; approval not guaranteed (I have not confirmed current terms). |
| Eventbrite | No public search | Eventbrite [shut down its public event search API in Dec 2019](https://groups.google.com/g/eventbrite-api/c/FT2MsDswdrA). Only scraping reaches it, and its terms forbid that. Treat as optional and at your own risk. |
| Venue, city and university calendars | Crawl | Many pages embed schema.org `Event` JSON-LD, which parses with no LLM and no layout breakage. Best scraping target. |
| Pages with no structured data | Playwright + Stagehand | Last resort. LLM cost per page, and breaks when sites redesign. |

**Pipeline, per run:** fetch, normalise to one event shape, geocode the venue, assign one category from a fixed list (a small LLM call when the source has none), dedupe the same event seen on two sources (match on venue location + start time + fuzzy title), then upsert. Events carry their source URL so the detail panel always links back.

**Scraping rules for the worker:** respect robots.txt, rate-limit per domain, identify with an honest user agent, store only facts plus a short description you write or summarise (not copied full text or images), and keep a per-source on/off switch so any site that objects can be dropped in one change.

## Plan

Four steps to v1. Step 1 must land first because it fixes the database schema and event shape everyone else builds on; after that, steps 2, 3 and 4 run in parallel as separate workstreams.

1. **Foundation.** Create the repo, Next.js app, Docker Compose for local Postgres + PostGIS, the schema (users, events, venues, categories, invites, RSVPs), Google sign-in, and a map page that centres on your location and shows seeded fake events. Done when it runs locally and on a Vercel preview.
2. **Event ingestion.** Build the worker: Ticketmaster first, then a JSON-LD crawler for a starter list of local venues, then Stagehand for the few pages that need it. Includes geocoding, categorising, dedupe and a Render cron schedule. Done when real events for your city refresh daily without manual steps.
3. **Discovery UI.** Colour-coded clustered pins, category / date / time / distance filters, the event detail panel, and an “I’m going” button. Done when you can find something to do this weekend from your phone.
4. **Invites and tracking.** Invite to the app or to an event by email (Resend) or by text (phone share sheet with a tracked link), accept flow, and a stats page: invites sent, accepted, and people brought per event. Done when a friend can accept from a text and show up in your counts.

**After v1:** recommendations (start with simple scoring on categories you save and attend; add embeddings only if that falls short), then Spotify.

### Workstreams and suggested agent settings

| Workstream | Model | Effort | Starts after |
| --- | --- | --- | --- |
| 1. Foundation: schema, auth, local setup | Opus 5.5 | High | Your decisions below |
| 2. Event ingestion worker | Opus 5.5 | High | Step 1 schema merged |
| 3. Discovery UI | Sonnet 5.5 | Medium | Step 1 merged |
| 4. Invites and tracking | Sonnet 5.5 | Medium | Step 1 merged |
| Review of each PR before merge | Opus 5.5 | High | Each PR |
| Runtime: categorising and Stagehand extraction inside the worker | Haiku 5.5 | n/a | Step 2 |

Why these: schema and ingestion decisions are expensive to undo and dedupe is genuinely tricky, so they get the strongest model. UI and invite flows are well-trodden patterns where Sonnet is fast and good enough. The per-page extraction runs thousands of times, so it should use the cheapest model that is accurate on a sample; test Haiku against Sonnet on 50 pages before committing.

Each workstream becomes its own thread with its own branch and pull request, so you can review them separately.

## Decisions and accounts needed from you

Step 1 can start as soon as the first two items are settled; the rest can arrive while it runs.

- [ ] **Repo:** a new private GitHub repo (I can create one in your account if you say so), and a name for the app.
- [ ] **Home city** for the first ingestion run and the starter list of venues.
- [ ] **Google Cloud project** with billing on: Maps JavaScript API, Geocoding API, and an OAuth client for sign-in. Set a budget alert.
- [ ] **Ticketmaster developer key** (free).
- [ ] **Vercel account**, linked to the repo.
- [ ] **Neon database** (through the Vercel Marketplace) or confirm Render Postgres instead.
- [ ] **Render account** for the ingestion cron job (already connected here).
- [ ] **Resend account** and a domain you own for sending invite email.
- [ ] **Anthropic API key** for the worker’s categorising and Stagehand extraction.
- [ ] **Eventbrite:** decide whether to scrape it at all, given its terms (my recommendation: skip it for v1).
- [ ] **Later:** Spotify developer app; Twilio only if you want the app itself to send texts.

## Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Scraping breaks or a site objects | Events vanish; possible takedown request | APIs first, JSON-LD second, per-source kill switch, health alert when a source returns zero events |
| Scraping terms of service | Legal exposure if this becomes public | Skip sites whose terms forbid it (Eventbrite included); keep it personal-scale until reviewed |
| Spotify access | Concert recommendations may only work for you and a few friends | Since Feb 2026, new [Development Mode apps need Premium and allow 5 users](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security); [extended access](https://developer.spotify.com/blog/2025-04-15-updating-the-criteria-for-web-api-extended-access) is limited to established, large-scale apps. Top artists and followed artists are [still available](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide). Fine for personal use; a blocker for a public launch. |
| App-sent SMS | US carriers block unregistered texts | Twilio requires [A2P 10DLC registration](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc), which takes time. v1 opens your phone’s own messaging app with the tracked link prefilled, so no registration and texts come from your number. |
| Google Maps costs | Surprise bill if traffic grows | Budget alert, cache geocodes per venue, cluster markers, query only the visible map area |
| Vercel limits | Headless browsers don’t fit serverless function limits | Ingestion runs on Render, never on Vercel |
| Thin coverage | Map looks empty outside big cities | Start with one city and measure events per week before adding sources |

## Sources

- [Ticketmaster: Getting started (quotas)](https://developer.ticketmaster.com/products-and-docs/apis/getting-started/)
- [Eventbrite: Event Search API shut down, Dec 2019](https://groups.google.com/g/eventbrite-api/c/FT2MsDswdrA)
- [Spotify: Update on developer access, Feb 2026](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)
- [Spotify: Web API quota updates, Jul 2026](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates)
- [Spotify: Extended access criteria, Apr 2025](https://developer.spotify.com/blog/2025-04-15-updating-the-criteria-for-web-api-extended-access)
- [Spotify: Feb 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)
- [Twilio: A2P 10DLC](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc)
