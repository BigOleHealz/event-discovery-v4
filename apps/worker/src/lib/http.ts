import { parseRobots } from "./robots";

/** Set WORKER_USER_AGENT to add a contact URL or email once the app has a public home. */
export const USER_AGENT = process.env.WORKER_USER_AGENT || "EventDiscoveryBot/0.1 (event listings for a local map)";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

export class RobotsDisallowedError extends Error {
  constructor(readonly url: string) {
    super(`robots.txt disallows ${url}`);
  }
}

export type RequestOptions = {
  signal?: AbortSignal;
  /** Check robots.txt first. On for crawled pages, off for official APIs and feeds. */
  respectRobots?: boolean;
  headers?: Record<string, string>;
  /** Milliseconds; default 30s. */
  timeoutMs?: number;
};

export interface HttpClient {
  text(url: string, opts?: RequestOptions): Promise<string>;
  json<T = unknown>(url: string, opts?: RequestOptions): Promise<T>;
}

type Options = {
  /** Minimum gap between requests to the same host, in ms. */
  minIntervalMs?: number;
  /** Per-host overrides, e.g. { "app.ticketmaster.com": 250 }. */
  hostIntervalMs?: Record<string, number>;
  retries?: number;
  fetchImpl?: typeof fetch;
};

/**
 * fetch with an honest user agent, a per-host rate limit, retries on 429/5xx,
 * and an optional robots.txt check (cached per host for the run).
 */
export function createHttpClient(options: Options = {}): HttpClient {
  const minInterval = options.minIntervalMs ?? 1000;
  const retries = options.retries ?? 2;
  const doFetch = options.fetchImpl ?? fetch;
  const nextSlot = new Map<string, number>();
  const robots = new Map<string, Promise<(path: string) => boolean>>();

  async function throttle(host: string, signal?: AbortSignal) {
    const gap = options.hostIntervalMs?.[host] ?? minInterval;
    const now = Date.now();
    const at = Math.max(now, nextSlot.get(host) ?? 0);
    nextSlot.set(host, at + gap);
    if (at > now) await sleep(at - now, signal);
  }

  async function raw(url: string, opts: RequestOptions, accept: string): Promise<Response> {
    const u = new URL(url);
    if (opts.respectRobots) {
      let check = robots.get(u.host);
      if (!check) {
        check = loadRobots(u, opts.signal);
        robots.set(u.host, check);
      }
      if (!(await check)(u.pathname + u.search)) throw new RobotsDisallowedError(url);
    }

    for (let attempt = 0; ; attempt++) {
      await throttle(u.host, opts.signal);
      const timeout = AbortSignal.timeout(opts.timeoutMs ?? 30_000);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
      let res: Response;
      try {
        res = await doFetch(url, {
          headers: { "user-agent": USER_AGENT, accept, ...opts.headers },
          signal,
          redirect: "follow",
        });
      } catch (err) {
        if (opts.signal?.aborted || attempt >= retries) throw err;
        await sleep(backoff(attempt), opts.signal);
        continue;
      }
      if (res.ok) return res;
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await res.body?.cancel();
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt), opts.signal);
        continue;
      }
      await res.body?.cancel();
      throw new HttpError(res.status, url);
    }
  }

  async function loadRobots(u: URL, signal?: AbortSignal) {
    try {
      const res = await doFetch(`${u.protocol}//${u.host}/robots.txt`, {
        headers: { "user-agent": USER_AGENT },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
      });
      // No robots.txt (4xx) means everything is allowed.
      if (!res.ok) return () => true;
      return parseRobots(await res.text(), USER_AGENT);
    } catch {
      return () => true;
    }
  }

  return {
    async text(url, opts = {}) {
      return (await raw(url, opts, "text/html,application/xhtml+xml,application/xml,text/calendar,*/*;q=0.8")).text();
    },
    async json(url, opts = {}) {
      return (await raw(url, opts, "application/json")).json() as never;
    },
  };
}

function backoff(attempt: number) {
  return 1000 * 2 ** attempt + Math.random() * 250;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    }, { once: true });
  });
}
