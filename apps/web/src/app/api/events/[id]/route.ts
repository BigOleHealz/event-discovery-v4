import { getEvent } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { eventIdSchema } from "@/lib/personal";

/** One event in full, for the detail view. */
export async function GET(_request: Request, ctx: RouteContext<"/api/events/[id]">) {
  const { id } = await ctx.params;
  const event = eventIdSchema.safeParse(id).success ? await getEvent(getDb(), id) : null;
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });
  return Response.json(event);
}
