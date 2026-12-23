import type { Locator, Page } from "@playwright/test";
import { detail, expect, expectNoSidewaysScroll, openFromList, ORCHESTRA, row, rows, STANDUP, test } from "./helpers";

/** Not in the middle of its animation. */
async function settled(el: Locator): Promise<boolean> {
  const before = await el.boundingBox();
  await el.page().waitForTimeout(60);
  return JSON.stringify(before) === JSON.stringify(await el.boundingBox());
}

test("the list opens with events, and a quick filter narrows it", async ({ page }) => {
  await page.goto("/");
  await expect(row(page, STANDUP)).toBeVisible();
  await expect(row(page, ORCHESTRA)).toBeAttached();
  await expectNoSidewaysScroll(page);

  const comedy = page.getByRole("group", { name: "Quick filters" }).getByRole("button", { name: "Comedy" });
  await comedy.click();
  await expect(row(page, ORCHESTRA)).toHaveCount(0);
  await expect(row(page, STANDUP)).toBeVisible();

  await comedy.click();
  await expect(row(page, ORCHESTRA)).toBeAttached();
});

test("the filters screen filters, says how many are left, and clears", async ({ page }) => {
  await page.goto("/");
  await expect(row(page, ORCHESTRA)).toBeAttached();
  await page.getByRole("button", { name: "Filters" }).click();
  const screen = page.getByRole("dialog", { name: "Filters" });
  await screen.getByRole("button", { name: "Comedy" }).click();
  await screen.getByRole("button", { name: /^Show [\d,]+ events?$/ }).click();
  await expect(screen).toBeHidden();
  await expect(row(page, STANDUP)).toBeVisible();
  await expect(row(page, ORCHESTRA)).toHaveCount(0);

  await page.getByRole("button", { name: "Filters (1)" }).click();
  await screen.getByRole("button", { name: "Clear" }).click();
  await screen.getByRole("button", { name: "Close filters" }).click();
  await expect(row(page, ORCHESTRA)).toBeAttached();
});

test("searching by words finds events, and says when nothing matches", async ({ page }) => {
  await page.goto("/");
  const box = page.getByRole("searchbox", { name: "Search events or places" });
  await box.fill("symphony");
  await box.press("Enter");
  await expect(row(page, ORCHESTRA)).toBeVisible();
  await expect(row(page, STANDUP)).toHaveCount(0);

  await box.fill("zzqxv");
  await page.getByRole("button", { name: "Find events: zzqxv" }).click();
  await expect(page.getByText("No events match “zzqxv”.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(row(page, STANDUP)).toBeVisible();
});

for (const [name, search] of [
  ["kept", (page: Page) => page.getByRole("button", { name: "Find events: symphony" }).click()],
  ["searched for when Enter came early too", null],
] as const) {
  test(`words typed before the page has finished loading are ${name}`, async ({ page }) => {
    let load = () => {};
    const held = new Promise<void>((resolve) => (load = resolve));
    await page.route("**/_next/static/**/*.js", async (route) => {
      await held;
      await route.continue().catch(() => {}); // the page may have been left by now
    });
    await page.goto("/", { waitUntil: "commit" });
    const box = page.getByRole("searchbox", { name: "Search events or places" });
    await expect(box).toHaveCount(1); // until its styles arrive, the page also shows the box meant for computers
    await box.fill("symphony");
    if (!search) await box.press("Enter", { noWaitAfter: true });
    load();
    await search?.(page);
    await expect(row(page, ORCHESTRA)).toBeVisible();
    await expect(row(page, STANDUP)).toHaveCount(0);
    await expect(box).toHaveValue("symphony");
    await expect(page).toHaveURL("/");
  });
}

test("an event opens at its own address, and Back returns to the list", async ({ page }) => {
  await openFromList(page, STANDUP);
  await expect(detail(page).getByText("Helium Comedy Club")).toBeVisible();
  await expect(page).toHaveTitle(new RegExp(STANDUP));
  await expectNoSidewaysScroll(page);

  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(detail(page)).toHaveCount(0);
  await expect(row(page, STANDUP)).toBeVisible();
});

test("a shared event link opens the event, with a file for the calendar", async ({ page }) => {
  await openFromList(page, STANDUP);
  await page.goto(page.url());
  await expect(detail(page).getByRole("heading", { name: STANDUP })).toBeVisible();

  const href = await detail(page).getByRole("link", { name: "Add to calendar" }).getAttribute("href");
  const file = await page.request.get(href!);
  expect(file.headers()["content-type"]).toContain("text/calendar");
  expect(await file.text()).toContain(`SUMMARY:${STANDUP}`);

  await page.getByRole("button", { name: "Back to results" }).click();
  await expect(row(page, STANDUP)).toBeVisible();
});

test("an event that doesn't exist says so", async ({ page }) => {
  await page.goto("/events/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Event not found" })).toBeVisible();
});

test("the list is raised and lowered by dragging its handle or tapping it", async ({ page }) => {
  await page.goto("/");
  await expect(row(page, STANDUP)).toBeAttached();
  const sheet = page.getByRole("complementary", { name: "Events" });
  const handle = sheet.getByRole("button", { name: /event list\./ });
  await expect(sheet).toHaveAttribute("data-snap", "half");

  const drag = async (by: number) => {
    await expect.poll(async () => settled(sheet)).toBe(true);
    const box = (await handle.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + 20];
    await page.mouse.move(x, y);
    await page.mouse.down();
    // A finger stays with what it touched. A mouse only does once the drag has begun, so begin it on the handle.
    await page.mouse.move(x, y + Math.sign(by) * 8, { steps: 2 });
    await page.mouse.move(x, y + by, { steps: 10 });
    await page.mouse.up();
  };
  await drag(-250);
  await expect(sheet).toHaveAttribute("data-snap", "full");
  await drag(600);
  await expect(sheet).toHaveAttribute("data-snap", "peek");
  await expect(handle).toBeInViewport({ ratio: 1 });
  await handle.click();
  await expect(sheet).toHaveAttribute("data-snap", "half");
  await expect(row(page, STANDUP)).toBeVisible();
});

test("Share hands the event's address to the phone, or copies it", async ({ page }) => {
  await openFromList(page, STANDUP);
  const url = page.url();
  await page.evaluate(() => {
    const share = async (data: ShareData) => void ((window as { shared?: ShareData }).shared = data);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
  });
  await detail(page).getByRole("button", { name: "Share" }).click();
  expect(await page.evaluate(() => (window as { shared?: ShareData }).shared)).toEqual({ title: STANDUP, url });

  // Where neither sharing nor copying works, the address is there to copy by hand.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("no")) } });
  });
  await detail(page).getByRole("button", { name: "Share" }).click();
  await expect(detail(page).locator(`input[value="${url}"]`)).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("text boxes are big enough that an iPhone doesn't zoom in on them", async ({ page }) => {
  const sizes = () =>
    page.locator("input, textarea").evaluateAll((all) => all.map((el) => parseFloat(getComputedStyle(el).fontSize)));
  await page.goto("/");
  await expect(row(page, STANDUP)).toBeAttached();
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(page.getByRole("dialog", { name: "Filters" })).toBeVisible();
  const found = await sizes();
  expect(found.length).toBeGreaterThan(1);
  expect(Math.min(...found)).toBeGreaterThanOrEqual(16);
});
