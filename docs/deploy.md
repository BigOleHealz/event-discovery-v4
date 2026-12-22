# Hosted database

The live database is Neon Postgres (project `event-discovery`, branch `production`, AWS US East 1) with PostGIS.

## Connection strings

Neon gives two for the same database. Its console shows both under **Connect**.

| String | Used by | Settings |
| --- | --- | --- |
| Pooled (`-pooler` in the host) | Website on Vercel, importer on Render | `DATABASE_URL`, with `DATABASE_PREPARE=false` |
| Direct | Migrations, reference data, backups | Never set on Vercel or Render |

Keep them out of the repo. On the owner's Mac they are in `.env.neon.local` at the repo root, which git ignores and
nothing loads by itself: `DATABASE_URL` is the pooled string and `DATABASE_URL_DIRECT` the direct one. `.env` stays
pointed at the local Docker database.

## Apply migrations and reference data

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

## Check it with a small import

City Winery needs no API key and supplies its own coordinates. This uses the pooled string, as Render will.

```sh
( set -a; . ./.env.neon.local; set +a; pnpm worker --source city-winery --days 14 )
```

## Back up and restore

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
