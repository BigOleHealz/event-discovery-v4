# Deploying

## Website

Live at https://event-discovery-v4.vercel.app, on the Vercel project `event-discovery-v4` (root directory `apps/web`).
Merging to `main` deploys it. To go back to an earlier version, open Vercel's **Deployments**, find the previous
production one and choose **Instant Rollback**. That doesn't undo database migrations.

Set these in Vercel for **Production** only, and redeploy after changing one:

| Variable | Value |
| --- | --- |
| `DATABASE_URL`, `DATABASE_PREPARE` | Pooled string below, and `false` |
| `BETTER_AUTH_SECRET` | Its own value, not the local one |
| `BETTER_AUTH_URL` | The live address, no trailing slash |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth web client |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Browser Maps key and map ID |
| `GOOGLE_GEOCODING_API_KEY` | Server key for place search. Never prefix it with `NEXT_PUBLIC_` |
| `RESEND_API_KEY`, `RESEND_FROM` | Not set yet: email invites stay off until a sending domain is verified (#36) |

Pull request previews build without a database, so they show the pages but no events or sign-in. Keep the live
connection string out of them.

In Google Cloud, the Maps key and the OAuth client accept `http://localhost:3000` and the live address. A new domain
must be added to both, and to `BETTER_AUTH_URL`.

Daily limits there, set under Google Maps Platform > Quotas, keep both services inside Google's 10,000 free uses a month:

| Limit | Value | When it runs out |
| --- | --- | --- |
| Geocoding API requests | 300 a day | Place search fails, and the daily import, which shares it, skips events it can't locate |
| Maps JavaScript API map loads | 300 a day | The map stops loading for everyone until the next day. Shared event links on phones and known crawlers start no map, to save loads |

A budget alert emails the billing admins at $5, $9 and $10 of spending in a month, across everything in the Google Cloud
project. It doesn't stop spending.

The live map uses the map ID "Event Discovery web" (JavaScript, vector), listed under Map Management.

Invite emails are limited to 20 per person and 90 for the whole site in any 24 hours, to stay under the 100 a day on
Resend's free plan. After moving to a paid plan, raise `EMAILS_PER_SITE` in `apps/web/src/lib/invite-links.ts`.

## Hosted database

The live database is Neon Postgres (project `event-discovery`, branch `production`, AWS US East 1) with PostGIS.

### Connection strings

Neon gives two for the same database. Its console shows both under **Connect**.

| String | Used by | Settings |
| --- | --- | --- |
| Pooled (`-pooler` in the host) | Website on Vercel, importer on GitHub Actions | `DATABASE_URL`, with `DATABASE_PREPARE=false` |
| Direct | Migrations, reference data, backups | Never set on Vercel or GitHub |

Keep them out of the repo. On the owner's Mac they are in `.env.neon.local` at the repo root, which git ignores and
nothing loads by itself: `DATABASE_URL` is the pooled string and `DATABASE_URL_DIRECT` the direct one. `.env` stays
pointed at the local Docker database.

### Apply migrations and reference data

Run this after merging a schema, category or source change. Everything is inside `( )`, so your shell doesn't stay
pointed at the live database. A variable set in the shell wins over `.env`. Check the printed host before going on.

```sh
(
  set -ae; . ./.env.neon.local
  DATABASE_URL="$DATABASE_URL_DIRECT"; DATABASE_PREPARE=true
  node -e 'console.log("Target:", new URL(process.env.DATABASE_URL).hostname)'
  printf 'Continue? [y/N] '; read -r ok; [ "$ok" = y ]
  pnpm db:migrate
  pnpm db:seed:reference
)
```

Never run plain `pnpm db:seed` or `pnpm test` against it: the first adds made-up events, and the tests write to the database.

### Check it with a small import

City Winery needs no API key and supplies its own coordinates. This uses the pooled string, as the daily import does.

```sh
( set -a; . ./.env.neon.local; set +a; pnpm worker --source city-winery --days 14 )
```

### Back up and restore

**Undo a recent mistake.** Neon keeps a short history, 6 hours on this project when it was set up. This rewinds the
whole database, so it also drops everything written since that time. It keeps the current state as a second branch.

```sh
npx neon@latest branches restore production '^self@2026-01-31T12:00:00Z' \
  --project-id <project-id> --preserve-under-name before-restore
```

**Keep a copy for longer.** `pg_dump` must be at least the server's version (18). Backups hold users' data, so store
them somewhere private and outside the repo.

```sh
( set -a; . ./.env.neon.local; set +a
  docker run --rm -e DATABASE_URL_DIRECT postgres:18 \
    sh -c 'pg_dump "$DATABASE_URL_DIRECT" -Fc' > ~/event-discovery-$(date +%F).dump )
```

Load a copy into a new, empty database first, never straight over the live one:
`pg_restore --no-owner -d "<empty database URL>" <file>`. The restore commands here have not been rehearsed yet.
