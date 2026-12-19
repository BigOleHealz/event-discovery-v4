import { bboxSchema, type EventSearch } from "@event-discovery/db/types";
import { isCategoryId } from "@event-discovery/db/categories";

export type ParseResult = { ok: true; search: EventSearch } | { ok: false; error: string };

/**
 * Parses `/api/events` query params:
 * `bbox=west,south,east,north` (required), `categories=music,comedy`,
 * `from` / `to` (ISO dates), `limit`.
 */
export function parseEventSearch(params: URLSearchParams): ParseResult {
  const rawBbox = params.get("bbox");
  if (!rawBbox) return { ok: false, error: "bbox is required (west,south,east,north)" };
  const bbox = bboxSchema.safeParse(rawBbox.split(",").map(Number));
  if (!bbox.success) return { ok: false, error: "bbox must be four numbers: west,south,east,north" };

  const categoryIds = params.get("categories")?.split(",").filter(Boolean);
  const unknown = categoryIds?.filter((c) => !isCategoryId(c));
  if (unknown?.length) return { ok: false, error: `unknown categories: ${unknown.join(", ")}` };

  const from = parseDate(params.get("from"));
  const to = parseDate(params.get("to"));
  if (from === "invalid" || to === "invalid") return { ok: false, error: "from/to must be ISO dates" };

  const limit = params.get("limit") ? Number(params.get("limit")) : undefined;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    return { ok: false, error: "limit must be a positive integer" };
  }

  return { ok: true, search: { bbox: bbox.data, categoryIds, from, to, limit } };
}

function parseDate(v: string | null): Date | undefined | "invalid" {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}
