# Event Discovery

Map-based event discovery: opens on your location, shows real upcoming events as colour-coded pins, filters by category, date, time and distance, and lets you invite friends and track who you brought.

Live at **https://event-discovery-v4.vercel.app**

- [Build plan](docs/plan.md)
- [Philadelphia event sources](docs/philadelphia-sources.md)

## Run locally

Needs Node 22+, pnpm 10 (`corepack enable`), and Docker.

```sh
pnpm install
cp .env.example .env        # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm db:up                  # Postgres + PostGIS on localhost:5432
pnpm db:migrate
pnpm db:seed                # categories, sources, 18 sample Philadelphia events
pnpm dev                    # http://localhost:3000
```

Without a Google Maps key the home page lists nearby events instead of drawing the map. Without Google OAuth credentials the sign-in button is hidden. Add the keys in `.env` to turn each on:

| Variable | Where to get it |
| --- | --- |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Google Cloud console, Maps JavaScript API. Restrict it to your domains. |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Google Cloud console, Map Management. `DEMO_MAP_ID` works locally. |
| `GOOGLE_GEOCODING_API_KEY` | Google Cloud console, Geocoding API. Server only: place search and the importer use it. Set a daily quota there as the hard spending limit. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud console, OAuth client (Web). Redirect URI: `http://localhost:3000/api/auth/callback/google` |

Browser tests at phone size: `pnpm --filter @event-discovery/web exec playwright install chromium webkit` once, then `pnpm test:e2e`. They build the site, need the local seeded database, and block Google's map, so they use no quota.

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm worker` (lists ingestion sources), `pnpm db:generate` (after a schema change).

Three commands fill or clean the database:

| Command | What it does |
| --- | --- |
| `pnpm db:seed:reference` | Adds the categories and event sources the site and importer need. Safe to repeat, and safe on a live database: a source you switched off stays off. |
| `pnpm db:seed` | The same, plus sample venues and 18 made-up events. Local and CI only, never on a live database. |
| `pnpm db:seed:clear` | Deletes the sample events. Imported events and the venues stay. |

## Layout

| Path | What |
| --- | --- |
| `apps/web` | Next.js app: map, API routes (`/api/events`, `/api/auth/*`), Google sign-in via Better Auth |
| `apps/worker` | Scheduled ingestion worker (runs on GitHub Actions, not Vercel) |
| `packages/db` | Drizzle schema, migrations, seed data, shared types and queries |

## Deploy

See [docs/deploy.md](docs/deploy.md) for the hosted database and the live website's settings.

- **Web:** Vercel project with root directory `apps/web`. Set the `.env` variables there, with `DATABASE_URL` pointing at Neon (pooled URL plus `DATABASE_PREPARE=false`) and `BETTER_AUTH_URL` set to the site URL. Add the production redirect URI to the Google OAuth client. Merging to `main` deploys to production.
- **Worker:** a daily GitHub Actions workflow that installs Chromium and runs `pnpm worker`, with `DATABASE_URL` and the API keys as repository secrets. See [the daily import](docs/daily-import.md).
