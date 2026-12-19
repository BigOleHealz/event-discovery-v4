import { getInterestSignals, setPickedCategories } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/invite-session";
import { interestsBodySchema } from "@/lib/personal";

/** The categories the user picked, plus what their RSVPs say about them. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to see your interests" }, { status: 401 });
  return Response.json(await getInterestSignals(getDb(), user.id));
}

/** Replaces the picked categories. Body: `{ categoryIds: string[] }`. */
export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to save your interests" }, { status: 401 });
  const parsed = interestsBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "categoryIds must be known category ids" }, { status: 400 });
  const picked = await setPickedCategories(getDb(), user.id, parsed.data.categoryIds);
  return Response.json({ picked });
}
