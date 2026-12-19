import path from "node:path";
import type { NextConfig } from "next";

// Monorepo root: lets Turbopack resolve the workspace packages and the hoisted pnpm store.
const workspaceRoot = path.join(__dirname, "..", "..");

// One .env at the repo root serves the web app, worker and db scripts.
try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env (e.g. on Vercel); use the platform's environment.
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@event-discovery/db"],
  serverExternalPackages: ["postgres"],
  outputFileTracingRoot: workspaceRoot,
  turbopack: {
    root: workspaceRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
