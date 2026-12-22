import { findEventById } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { eventIdSchema } from "@/lib/personal";

/** One event, whatever its date or status: `{ event }`. */
export async function GET(_request: Request, ctx: RouteContext<"/api/events/[id]">) {
  const { id } = await ctx.params;
  const event = eventIdSchema.safeParse(id).success ? await findEventById(getDb(), id) : null;
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });
  return Response.json({ event });
}
