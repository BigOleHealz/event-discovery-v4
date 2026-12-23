import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env, as in CI.
}

// The tests add people, answers and invites, so they must never reach a real database.
const databaseUrl = process.env.DATABASE_URL ?? "";
if (!databaseUrl || !["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Browser tests write to the database: point DATABASE_URL at a local, seeded one.");
}

// Shared by the server and the tests' own sessions. Kept in the environment because workers load this file again.
process.env.BETTER_AUTH_SECRET = process.env.E2E_AUTH_SECRET ??= randomBytes(32).toString("base64url");

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  // No retries: a test that only sometimes passes should be fixed.
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    ...devices["iPhone 14"],
    browserName: "chromium",
    baseURL,
    locale: "en-US",
    timezoneId: "America/New_York",
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: `pnpm build && pnpm start -p ${PORT}`,
    url: `${baseURL}/invite`,
    timeout: 180_000,
    env: {
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
      // Enough to offer sign-in. The tests stop the browser before it reaches Google.
      GOOGLE_CLIENT_ID: "e2e",
      GOOGLE_CLIENT_SECRET: "e2e",
      // No map, email or place lookups: those cost money or reach real people. The site then shows its list alone.
      NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: "",
      GOOGLE_GEOCODING_API_KEY: "",
      RESEND_API_KEY: "",
    },
  },
});
