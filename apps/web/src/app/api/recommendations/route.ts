import { recommendEvents } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/invite-session";
import { parseRecommendationQuery } from "@/lib/personal";

/** "For you": `?near=lng,lat&radiusKm=25&limit=20`. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to get picks for you" }, { status: 401 });
  const parsed = parseRecommendationQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  return Response.json(await recommendEvents(getDb(), { userId: user.id, ...parsed.query }));
}
