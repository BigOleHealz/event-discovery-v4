import type { Browser, BrowserContext, Page } from "playwright";
import { RobotsDisallowedError, type HttpClient, USER_AGENT } from "./http";

export type RenderOptions = {
  /** Wait for this CSS selector before reading the page (e.g. the event list). */
  waitFor?: string;
  /** Click this "load more" button up to `loadMoreTimes` times. */
  loadMore?: string;
  loadMoreTimes?: number;
  timeoutMs?: number;
};

export type RenderedPage = {
  url: string;
  html: string;
  /** Page text with links kept as [text](url), for LLM extraction. */
  text: string;
};

/**
 * One headless Chromium per run, opened on first use. Runs on Render (Docker image with
 * Chromium), never on Vercel. Images, fonts and media are not downloaded.
 */
export class PageRenderer {
  private browser: Promise<Browser> | null = null;
  private context: Promise<BrowserContext> | null = null;

  constructor(private readonly http: HttpClient) {}

  async render(url: string, opts: RenderOptions = {}, signal?: AbortSignal): Promise<RenderedPage> {
    if (!(await this.http.allowedByRobots(url, signal))) throw new RobotsDisallowedError(url);
    await this.http.waitForSlot(url, signal);
    const page = await (await this.getContext()).newPage();
    const timeout = opts.timeoutMs ?? 45_000;
    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout });
      if (opts.waitFor) await page.waitForSelector(opts.waitFor, { timeout }).catch(() => undefined);
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await waitForTextToSettle(page);
      for (let i = 0; opts.loadMore && i < (opts.loadMoreTimes ?? 3); i++) {
        const button = page.locator(opts.loadMore).first();
        if (!(await button.isVisible().catch(() => false))) break;
        await button.click({ timeout: 5_000 }).catch(() => undefined);
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      }
      return { url: page.url(), html: await page.content(), text: await pageText(page) };
    } finally {
      await page.close();
    }
  }

  async close() {
    if (this.browser) await (await this.browser).close().catch(() => undefined);
    this.browser = null;
    this.context = null;
  }

  private getContext() {
    this.context ??= this.getBrowser().then(async (b) => {
      const ctx = await b.newContext({ userAgent: USER_AGENT, locale: "en-US", timezoneId: "America/New_York" });
      await ctx.route("**/*", (route) =>
        ["image", "media", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue(),
      );
      return ctx;
    });
    return this.context;
  }

  private getBrowser() {
    this.browser ??= import("playwright").then(({ chromium }) =>
      chromium.launch({
        // Set to use a Chromium other than the one bundled with this Playwright version.
        executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
        // Route through an outbound proxy when the environment has one.
        proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "<-loopback>,localhost,127.0.0.1" } : undefined,
      }),
    );
    return this.browser;
  }
}

/**
 * Visible text of the page's main content, with links as [text](absolute url) and
 * headings/list items on their own lines. Navigation, footers and scripts are dropped.
 * Kept as a string: tsx/esbuild would otherwise inject helpers that don't exist in the page.
 */
const PAGE_TEXT_SCRIPT = `(() => {
  const root = document.querySelector("main") || document.body;
  const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "NAV", "FOOTER", "HEADER", "FORM", "IFRAME"]);
  const block = new Set(["P", "DIV", "LI", "SECTION", "ARTICLE", "H1", "H2", "H3", "H4", "H5", "H6", "TR", "BR", "TIME"]);
  const out = [];
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) { out.push(node.textContent || ""); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node;
    if (skip.has(el.tagName) && el !== root) return;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return;
    if (block.has(el.tagName)) out.push("\\n");
    if (el.tagName === "A" && el.href && el.href.startsWith("http")) {
      const text = (el.innerText || "").replace(/\\s+/g, " ").trim();
      if (text) out.push(" [" + text + "](" + el.href + ") ");
      return;
    }
    if (el.tagName === "TIME" && el.getAttribute("datetime")) out.push("(" + el.getAttribute("datetime") + ") ");
    el.childNodes.forEach(walk);
    if (block.has(el.tagName)) out.push("\\n");
  }
  walk(root);
  return out.join("").replace(/[ \\t\\u00a0]+/g, " ").replace(/ *\\n\\s*/g, "\\n").trim();
})()`;

/**
 * Some listings fetch their data after the network first goes quiet. Wait until the
 * page's text stops changing (checked every second, up to `maxMs`) and no "Loading" placeholder is left.
 */
async function waitForTextToSettle(page: Page, maxMs = 15_000) {
  const read = () => page.evaluate("document.body ? document.body.innerText : ''").catch(() => "") as Promise<string>;
  let last = await read();
  for (let waited = 0; waited < maxMs; waited += 1000) {
    await page.waitForTimeout(1000);
    const now = await read();
    if (now.length === last.length && !/^\s*loading\b/im.test(now)) return;
    last = now;
  }
}

async function pageText(page: Page): Promise<string> {
  return page.evaluate(PAGE_TEXT_SCRIPT) as Promise<string>;
}
