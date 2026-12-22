import { findEventsInBounds } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { parseEventSearch } from "@/lib/event-search";

/** Every event in view, in brief, as `{ events, total }`. `/api/events/[id]` has the rest of one event. */
export async function GET(request: Request) {
  const parsed = parseEventSearch(new URL(request.url).searchParams);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  return Response.json(await findEventsInBounds(getDb(), parsed.search));
}
