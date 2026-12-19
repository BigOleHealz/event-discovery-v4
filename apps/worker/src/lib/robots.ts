type Rule = { allow: boolean; path: string };

/** Whether a path may be fetched, plus the site's Crawl-delay for us in seconds, if it sets one. */
export type RobotsCheck = ((path: string) => boolean) & { crawlDelaySeconds?: number };

/**
 * Minimal robots.txt reader: the group for our user agent (or `*`), longest-match
 * wins, `*` and `$` wildcards supported. Enough to honour what venue sites publish.
 */
export function parseRobots(text: string, userAgent: string): RobotsCheck {
  const ua = userAgent.toLowerCase();
  type Group = { agents: string[]; rules: Rule[]; crawlDelay?: number };
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      lastWasAgent = false;
      if (value) current.rules.push({ allow: key === "allow", path: value });
    } else if (key === "crawl-delay") {
      lastWasAgent = false;
      const n = Number(value);
      if (!Number.isFinite(n) || n <= 0) continue;
      // A Crawl-delay before any User-agent line (as some Yoast files have) applies to everyone.
      if (!current) {
        current = { agents: ["*"], rules: [] };
        groups.push(current);
      }
      current.crawlDelay = n;
    } else {
      lastWasAgent = false;
    }
  }

  const token = ua.split(/[\s/]/)[0] ?? ua;
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  const rules = chosen.flatMap((g) => g.rules);
  const delays = chosen.map((g) => g.crawlDelay).filter((d): d is number => d != null);

  const check: RobotsCheck = (path: string) => {
    let best: Rule | null = null;
    for (const r of rules) {
      if (matches(r.path, path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) {
        best = r;
      }
    }
    return best ? best.allow : true;
  };
  if (delays.length) check.crawlDelaySeconds = Math.max(...delays);
  return check;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp(`^${body.split("*").map(escapeRe).join(".*")}${anchored ? "$" : ""}`);
  return re.test(path);
}

function escapeRe(s: string): string {
  return s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}
