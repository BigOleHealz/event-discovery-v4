import { cacheLife } from "next/cache";
import { geocodePlace, normalizePlaceQuery } from "@/lib/places";
import { createRateLimiter } from "@/lib/rate-limit";

const MINUTE = 60_000;
/** Each uncached lookup is billable and anyone can call this, so limit one visitor and everyone together. */
const perVisitor = createRateLimiter({ limit: 15, windowMs: MINUTE });
const everyone = createRateLimiter({ limit: 1000, windowMs: 24 * 60 * MINUTE });

/** `GET /api/places?q=rittenhouse square` answers `{ place: { label, point } | null }`. */
export async function GET(request: Request) {
  // Browsers send this header; it stops other websites from using our search.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return Response.json({ error: "Not allowed" }, { status: 403 });

  const query = normalizePlaceQuery(new URL(request.url).searchParams.get("q"));
  if (!query) return Response.json({ error: "q must be 2 to 120 characters" }, { status: 400 });
  if (!process.env.GOOGLE_GEOCODING_API_KEY) {
    return Response.json({ error: "Place search is not configured" }, { status: 503 });
  }

  const visitor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!perVisitor.allow(visitor)) return Response.json({ error: "Too many searches" }, { status: 429 });

  try {
    return Response.json({ place: await lookUp(query) });
  } catch {
    return Response.json({ error: "Place search failed" }, { status: 503 });
  }
}

/** Cached per query. Google allows keeping coordinates for up to 30 days. */
async function lookUp(query: string) {
  "use cache";
  cacheLife({ stale: 300, revalidate: 7 * 86_400, expire: 29 * 86_400 });
  try {
    // Only reached on a cache miss, so this counts paid lookups.
    if (!everyone.allow("all")) throw new Error("daily lookup limit reached");
    return await geocodePlace(query, process.env.GOOGLE_GEOCODING_API_KEY!);
  } catch (e) {
    // Logged here because Next hides the message of an error that leaves a cached function.
    console.error("Place search failed:", e instanceof Error ? e.message : e);
    throw e; // failures aren't cached
  }
}
