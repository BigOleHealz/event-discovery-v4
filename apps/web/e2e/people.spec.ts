import type { Page } from "@playwright/test";
import { detail, expect, expectNoSidewaysScroll, openFromList, STANDUP, test, watchErrors } from "./helpers";

/** Stands in for Google's sign-in page, and reports the address the site sent the visitor to. */
async function stopAtGoogle(page: Page): Promise<() => URL> {
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Google</h1>" }));
  return () => new URL(page.url());
}

const goingButton = (page: Page) => detail(page).getByRole("button", { name: "I'm going" });

test("signed out, I'm going leads to Google, and is saved on return", async ({ page, context, newPerson, baseURL }) => {
  const google = await stopAtGoogle(page);
  await openFromList(page, STANDUP);
  const eventUrl = page.url();
  const asked = page.waitForRequest("**/api/auth/sign-in/social");
  await goingButton(page).click();
  expect((await asked).postDataJSON()).toMatchObject({ provider: "google", callbackURL: new URL(eventUrl).pathname });
  await expect(page.getByRole("heading", { name: "Google" })).toBeVisible();
  expect(google().searchParams.get("redirect_uri")).toBe(`${baseURL}/api/auth/callback/google`);

  // Google's own part can't run here, so come back the way it would send them: signed in, to the same event.
  await (await newPerson("Robin Reed")).signIn(context);
  await page.goto(eventUrl);
  await expect(goingButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(goingButton(page)).toBeEnabled(); // saved

  await page.goto("/my-events");
  await expect(page.getByRole("link", { name: new RegExp(`${STANDUP}.*Going`) })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("an answer is saved even when the visitor leaves at once", async ({ page, context, newPerson }) => {
  await (await newPerson("Robin Reed")).signIn(context);
  await openFromList(page, STANDUP);
  const url = page.url();
  await goingButton(page).click();
  await page.goto("/my-events");
  await expect(async () => {
    await page.goto(url);
    await expect(goingButton(page)).toBeEnabled();
    await expect(goingButton(page)).toHaveAttribute("aria-pressed", "true", { timeout: 200 });
  }).toPass({ timeout: 10_000 });
});

test("going back from Google leaves the button ready", async ({ page }) => {
  await stopAtGoogle(page);
  await openFromList(page, STANDUP);
  await goingButton(page).click();
  await expect(page.getByRole("heading", { name: "Google" })).toBeVisible();
  await page.goBack();
  await expect(goingButton(page)).toBeEnabled();
  await expect(goingButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("giving up at Google leaves nothing behind", async ({ page, context, newPerson }) => {
  await stopAtGoogle(page);
  await openFromList(page, STANDUP);
  const eventUrl = page.url();
  await goingButton(page).click();
  await expect(page.getByRole("heading", { name: "Google" })).toBeVisible();

  await page.goto(eventUrl); // still signed out
  await expect(goingButton(page)).toBeEnabled();
  await (await newPerson("Robin Reed")).signIn(context);
  await page.goto(eventUrl);
  await expect(goingButton(page)).toBeEnabled();
  await expect(goingButton(page)).toHaveAttribute("aria-pressed", "false");
});

test("an invite goes from one phone to another and is counted", async ({ page, context, newContext, newPerson }) => {
  await context.addInitScript(() => {
    navigator.share = async (data) => void ((window as { shared?: ShareData }).shared = data);
  });
  await (await newPerson("Ada Host")).signIn(context);
  await openFromList(page, STANDUP);
  await detail(page).getByRole("link", { name: "Invite friends" }).click();
  await page.getByRole("button", { name: "Share invite link" }).click();
  await expect(page.getByText(/^Shared\./)).toBeVisible();
  const shared = await page.evaluate(() => (window as { shared?: ShareData }).shared?.text ?? "");
  const link = /https?:\S+\/invite\/\S+/.exec(shared)![0];
  await expectNoSidewaysScroll(page);

  // Drawing the message's preview is not the friend opening it.
  const preview = await page.request.get(link, { headers: { "user-agent": "WhatsApp/2.23.20.0", cookie: "" } });
  expect(await preview.text()).toContain(STANDUP);
  await page.goto("/invite");
  const count = (label: string) => page.locator("dl > div").filter({ hasText: label }).locator("dd");
  await expect(count("Sent")).toHaveText("1");
  await expect(count("Opened")).toHaveText("0");

  const friendContext = await newContext();
  await (await newPerson("Ben Friend")).signIn(friendContext);
  const friend = await friendContext.newPage();
  const errors = watchErrors(friend);
  await friend.goto(link);
  await expect(friend.getByText("Ada Host invited you to")).toBeVisible();
  await friend.getByRole("button", { name: "I'm going" }).click();
  await expect(friend.getByText("✓ You're going")).toBeVisible();
  await expectNoSidewaysScroll(friend);

  await page.reload();
  await expect(count("Opened")).toHaveText("1");
  await expect(count("Accepted")).toHaveText("1");
  await expect(count("Going")).toHaveText("1");
  expect(errors).toEqual([]);
});

test("one person's answers and invites don't show to another", async ({ page, context, newContext, newPerson }) => {
  await (await newPerson("Ada Host")).signIn(context);
  await openFromList(page, STANDUP);
  const eventUrl = page.url();
  await goingButton(page).click();
  await expect(goingButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(goingButton(page)).toBeEnabled();
  await page.goto("/my-events");
  await expect(page.getByRole("link", { name: new RegExp(STANDUP) })).toBeVisible();

  const otherContext = await newContext();
  await (await newPerson("Cal Other")).signIn(otherContext);
  const other = await otherContext.newPage();
  await other.goto("/my-events");
  await expect(other.getByText(/^Nothing coming up/)).toBeVisible();
  await other.goto(eventUrl);
  await expect(goingButton(other)).toBeEnabled();
  await expect(goingButton(other)).toHaveAttribute("aria-pressed", "false");
  await expect(other.getByText("Ada")).toHaveCount(0);

  const strangerContext = await newContext();
  const stranger = await strangerContext.newPage();
  await stranger.goto("/my-events");
  await expect(stranger.getByText(/^Sign in to see the events/)).toBeVisible();
  for (const path of ["/api/invites/stats", "/api/me/interests", "/api/recommendations"]) {
    expect((await stranger.request.get(path)).status(), path).toBe(401);
  }
});
