# Event Discovery: notes for agents

Read `docs/plan.md` for scope and `docs/philadelphia-sources.md` for event sources.

## Layout

- `apps/web`: Next.js 16 app (map UI, API routes, Better Auth). Deploys to Vercel with root directory `apps/web`.
  Next 16 differs from older versions: read `apps/web/AGENTS.md` and `apps/web/node_modules/next/dist/docs/` before writing Next code. `cacheComponents` is on, so request-time reads (`headers()`, `cookies()`) must sit inside `<Suspense>`.
- `apps/worker`: ingestion worker. Runs on a daily GitHub Actions schedule (`.github/workflows/import.yml`), never on Vercel. Adapters implement `SourceAdapter` in `src/adapters/types.ts` and emit `NormalizedEvent`.
- `packages/db`: Drizzle schema, migrations, seed, shared types and queries. The single source of truth for data shapes.

## Rules

- One `.env` at the repo root; everything reads it. Never commit secrets (the repo is public).
- Import drizzle operators (`eq`, `and`, `sql`, ...) from `@event-discovery/db`, not `drizzle-orm`, to avoid duplicate-instance type errors.
- Client components import only `@event-discovery/db/categories` and `@event-discovery/db/types` (the root export pulls in the Postgres driver).
- `location` columns are PostGIS `geometry(point, 4326)`. Write them with `toPoint(lng, lat)`; Drizzle's `{ x, y }` writer sends SRID 0, which Postgres rejects.
- Schema change: edit `packages/db/src/schema.ts`, run `pnpm db:generate`, commit the migration, then `pnpm db:migrate`. Never edit an applied migration.
- Categories live in `packages/db/src/categories.ts`; there is no separate "type".
- Before pushing: `pnpm typecheck && pnpm lint && pnpm test && pnpm build` (CI runs the same with a PostGIS service, plus `pnpm test:e2e`, the phone-size browser tests in `apps/web/e2e`).
