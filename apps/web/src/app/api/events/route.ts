import { findEventsInBounds } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { parseEventSearch } from "@/lib/event-search";

export async function GET(request: Request) {
  const parsed = parseEventSearch(new URL(request.url).searchParams);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const events = await findEventsInBounds(getDb(), parsed.search);
  return Response.json({ events });
}
