import { eq, getRsvp, schema, setRsvp } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/invite-session";
import { eventIdSchema, rsvpBodySchema } from "@/lib/personal";

/** The signed-in user's RSVP to this event: `{ status: "going" | "interested" | null }`. */
export async function GET(_request: Request, ctx: RouteContext<"/api/events/[id]/rsvp">) {
  const { id } = await ctx.params;
  if (!eventIdSchema.safeParse(id).success) return Response.json({ error: "Event not found" }, { status: 404 });
  const user = await getSessionUser();
  if (!user) return Response.json({ status: null, signedIn: false });
  return Response.json({ status: await getRsvp(getDb(), user.id, id), signedIn: true });
}

/** Sets or clears the RSVP. Body: `{ status: "going" | "interested" | null }`. */
export async function PUT(request: Request, ctx: RouteContext<"/api/events/[id]/rsvp">) {
  const { id } = await ctx.params;
  if (!eventIdSchema.safeParse(id).success) return Response.json({ error: "Event not found" }, { status: 404 });
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to RSVP" }, { status: 401 });
  const parsed = rsvpBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "status must be going, interested or null" }, { status: 400 });

  const db = getDb();
  const [event] = await db.select({ id: schema.events.id }).from(schema.events).where(eq(schema.events.id, id));
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });
  await setRsvp(db, user.id, id, parsed.data.status);
  return Response.json({ status: parsed.data.status, signedIn: true });
}
