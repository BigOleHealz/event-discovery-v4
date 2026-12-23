import { detail, expect, expectNoSidewaysScroll, openFromList, ORCHESTRA, row, rows, STANDUP, test } from "./helpers";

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
