import { randomUUID } from "node:crypto";
import { detail, expect, openFromList, STANDUP, test } from "./helpers";

test("look", async ({ page, context, newPerson }, info) => {
  test.setTimeout(120_000);
  const shot = async (name: string) => {
    await page.waitForTimeout(1500);
    if (info.repeatEachIndex) return;
    const jpg = (await page.screenshot({ type: "jpeg", quality: 45, scale: "css" })).toString("base64");
    for (let i = 0; i * 3000 < jpg.length; i++) console.log(`IMG ${info.project.name}-${name} ${i} ${jpg.slice(i * 3000, i * 3000 + 3000)}`);
  };
  void randomUUID;
  await context.unrouteAll();
  await context.addInitScript(() => Object.defineProperty(window, "gm_authFailure", { get() {}, set() {} }));
  await context.route("**/maps.googleapis.com/maps/api/js?**", (route) => {
    const url = new URL(route.request().url());
    url.searchParams.delete("key");
    return route.continue({ url: url.href });
  });
  const pins = () => page.evaluate(() => document.querySelectorAll("gmp-advanced-marker").length);
  await page.goto("/");
  await expect.poll(pins, { timeout: 20_000 }).toBeGreaterThan(3);
  await shot("1-home");
  await (await newPerson("Dana Lee")).signIn(context);
  await openFromList(page, STANDUP);
  await shot("2-event");
  const button = detail(page).getByRole("button", { name: "I'm going" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await page.goto(page.url());
  await shot("3-link");
  await page.getByRole("button", { name: "Show map" }).click();
  await expect.poll(pins, { timeout: 20_000 }).toBeGreaterThan(3);
  await shot("4-link-map");
  await page.goto("/my-events");
  await shot("5-my-events");
  await page.goto("/invite");
  await shot("6-invite");
  await page.goto("/");
  await page.getByRole("button", { name: "Filters" }).click();
  await shot("7-filters");
});
