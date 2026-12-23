import { findUpcomingArtists, MAX_ARTIST_NAME } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/invite-session";

/** Artists with an upcoming event, to suggest while someone types: `?q=low`. */
export async function GET(request: Request) {
  if (!(await getSessionUser())) return Response.json({ error: "Sign in to pick artists" }, { status: 401 });
  const text = (new URL(request.url).searchParams.get("q") ?? "").slice(0, MAX_ARTIST_NAME);
  return Response.json({ artists: await findUpcomingArtists(getDb(), text) });
}
