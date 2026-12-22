/**
 * Fixed-window counters held in memory, so each server instance counts on its own. That slows a
 * script down; it is not a hard ceiling. For a paid API, also set a daily quota with the provider.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  let windowStart = 0;
  let counts = new Map<string, number>();
  return {
    /** Counts one use, and says whether it is within the limit. */
    allow(key: string, now = Date.now()): boolean {
      if (now - windowStart >= windowMs) {
        windowStart = now;
        counts = new Map();
      }
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return n <= limit;
    },
  };
}
