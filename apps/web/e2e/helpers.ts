import { createHmac, randomInt, randomUUID } from "node:crypto";
import { test as base, expect, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import { createDb, eq, schema, type Database } from "@event-discovery/db";

export { expect };

export type Person = { id: string; name: string; signIn: (context: BrowserContext) => Promise<void> };

/** Samples from packages/db/src/seed-data.ts that are always still to come. */
export const STANDUP = "Sample: Stand-up showcase";
export const ORCHESTRA = "Sample: Symphony orchestra matinee";

export const test = base.extend<
  { newPerson: (name: string) => Promise<Person>; newContext: (options?: BrowserContextOptions) => Promise<BrowserContext>; noPageErrors: void },
  { db: Database }
>({
  db: [
    async ({}, provide) => {
      const db = createDb();
      await provide(db);
      await db.$client.end();
    },
    { scope: "worker" },
  ],
  /** Each test is its own visitor, as sign-in allows one address only a few tries in ten seconds. */
  extraHTTPHeaders: async ({}, provide) => {
    const part = () => randomInt(1, 255);
    await provide({ "x-forwarded-for": `10.${part()}.${part()}.${part()}` });
  },
  context: async ({ context }, provide) => {
    await stopMap(context);
    await provide(context);
  },
  /** A second phone, or another device with `options`. */
  newContext: async ({ browser }, provide) => {
    const contexts: BrowserContext[] = [];
    await provide(async (options) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      await stopMap(context);
      return context;
    });
    for (const context of contexts) await context.close();
  },
  /** Someone with an account and a session, removed with all they did when the test ends. */
  newPerson: async ({ db, baseURL }, provide) => {
    const ids: string[] = [];
    await provide(async (name) => {
      const id = randomUUID();
      const token = randomUUID();
      await db.insert(schema.user).values({ id, name, email: `${id}@example.test` });
      ids.push(id);
      await db.insert(schema.session).values({ id, token, userId: id, expiresAt: new Date(Date.now() + 3_600_000) });
      // The cookie Better Auth sets: the session's token and its signature.
      const signature = createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(token).digest("base64");
      const cookie = { name: "better-auth.session_token", value: encodeURIComponent(`${token}.${signature}`), url: baseURL! };
      return { id, name, signIn: (context) => context.addCookies([cookie]) };
    });
    for (const id of ids) await db.delete(schema.user).where(eq(schema.user.id, id));
  },
  noPageErrors: [
    async ({ page }, provide) => {
      const errors = watchErrors(page);
      await provide();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/** Google's map can't be reached, so the site falls back to its list and no map load is ever used. */
const stopMap = (context: BrowserContext) => context.route("https://maps.googleapis.com/**", (route) => route.abort());

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/** Nothing on the page is wider than the phone. */
export async function expectNoSidewaysScroll(page: Page) {
  const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(content).toBeLessThanOrEqual(screen!);
}

export const rows = (page: Page) => page.getByTestId("event-row");
export const row = (page: Page, title: string) => rows(page).filter({ hasText: title }).first();
export const detail = (page: Page) => page.getByTestId("event-detail");

export async function openFromList(page: Page, title: string) {
  await page.goto("/");
  await row(page, title).click();
  await expect(detail(page).getByRole("heading", { name: title })).toBeVisible();
  await expect(page).toHaveURL(/\/events\/[0-9a-f-]{36}$/);
}
