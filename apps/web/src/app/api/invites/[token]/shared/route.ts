import { TOKEN_PATTERN, markSharedSchema } from "@/lib/invite-links";
import { getSessionUser } from "@/lib/invite-session";
import { markShared } from "@/lib/invites";

/** The inviter shared this prepared link, so count it as sent. */
export async function POST(request: Request, ctx: RouteContext<"/api/invites/[token]/shared">) {
  const { token } = await ctx.params;
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to send invites" }, { status: 401 });
  const parsed = markSharedSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "channel must be sms or link" }, { status: 400 });
  const found = TOKEN_PATTERN.test(token) && (await markShared(token, user.id, parsed.data.channel));
  if (!found) return Response.json({ error: "Invite not found" }, { status: 404 });
  return Response.json({ shared: true });
}
