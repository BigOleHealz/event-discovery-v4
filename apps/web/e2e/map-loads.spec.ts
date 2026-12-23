import { devices, type Page } from "@playwright/test";
import { detail, expect, openFromList, row, STANDUP, test } from "./helpers";

/** Requests for Google's map code, without which no map load can be used. They never arrive (see playwright.config.ts). */
function watchMap(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).hostname === "maps.googleapis.com") asked.push(r.url());
  });
  return asked;
}

async function eventLink(page: Page): Promise<string> {
  await openFromList(page, STANDUP);
  const url = page.url();
  await page.goto("about:blank");
  return url;
}

/** The event is there and its buttons work, so the page has settled. */
async function expectEvent(page: Page) {
  await expect(detail(page).getByRole("heading", { name: STANDUP })).toBeVisible();
  await expect(detail(page).getByRole("button", { name: "I'm going" })).toBeEnabled();
}

test("the main screen starts the map at once", async ({ page }) => {
  const asked = watchMap(page);
  await page.goto("/");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
});

for (const [name, start] of [
  ["Show map", (page: Page) => page.getByRole("button", { name: "Show map" }).click()],
  ["lowering the event", (page: Page) => page.getByRole("button", { name: "Lower the event list." }).click()],
  ["going back to the results", (page: Page) => page.getByRole("button", { name: "Back to results" }).click()],
] as const) {
  test(`a shared event starts no map on a phone, until ${name}`, async ({ page }) => {
    const link = await eventLink(page);
    const asked = watchMap(page);
    await page.goto(link);
    await expectEvent(page);
    await expect(page.getByRole("button", { name: "Show map" })).toBeInViewport({ ratio: 1 });
    expect(asked).toEqual([]);
    await start(page);
    await expect.poll(() => asked.length).toBeGreaterThan(0);
  });
}

test("a computer starts the map for a shared event", async ({ page, browser }) => {
  const link = await eventLink(page);
  const context = await browser.newContext({ ...devices["Desktop Chrome"] });
  const computer = await context.newPage();
  const asked = watchMap(computer);
  await computer.goto(link);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await context.close();
});

test("a crawler reads events and starts no map", async ({ page, browser }) => {
  const link = await eventLink(page);
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" });
  const crawler = await context.newPage();
  const asked = watchMap(crawler);
  await crawler.goto(link);
  await expectEvent(crawler);
  await crawler.goto("/");
  await expect(row(crawler, STANDUP)).toBeAttached();
  expect(asked).toEqual([]);
  await context.close();
});
