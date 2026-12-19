import { getSessionUser } from "@/lib/invite-session";
import { getInviteStats } from "@/lib/invites";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to see your stats" }, { status: 401 });
  return Response.json(await getInviteStats(user.id));
}
