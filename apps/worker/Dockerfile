# Ingestion worker image for Render (cron job). Includes Chromium for pages that need JavaScript.
# Keep the tag in step with the `playwright` version in apps/worker/package.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

WORKDIR /app
RUN npm install -g pnpm@10.28.0
COPY . .
RUN pnpm install --frozen-lockfile --filter "@event-discovery/worker..."

ENV NODE_ENV=production
CMD ["pnpm", "worker"]
