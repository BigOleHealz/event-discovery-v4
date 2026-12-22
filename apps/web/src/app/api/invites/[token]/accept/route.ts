import { TOKEN_PATTERN } from "@/lib/invite-links";
import { getSessionUser } from "@/lib/invite-session";
import { acceptInvite } from "@/lib/invites";

export async function POST(request: Request, ctx: RouteContext<"/api/invites/[token]/accept">) {
  const { token } = await ctx.params;
  if (!TOKEN_PATTERN.test(token)) return Response.json({ error: "Invalid invite" }, { status: 404 });
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to accept" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { rsvp?: unknown };
  const result = await acceptInvite(token, user.id, body.rsvp === true);
  if (result === "not-found") return Response.json({ error: "Invite not found" }, { status: 404 });
  if (result === "event-closed") return Response.json({ error: "This event is no longer open" }, { status: 409 });
  return Response.json({ result });
}
