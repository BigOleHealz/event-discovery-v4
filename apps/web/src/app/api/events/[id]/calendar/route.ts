import { findEventById } from "@event-discovery/db";
import { icsFile } from "@/lib/calendar";
import { getDb } from "@/lib/db";
import { eventPath } from "@/lib/event-path";
import { appBaseUrl } from "@/lib/invite-session";
import { eventIdSchema } from "@/lib/personal";

/** One event as a calendar file. */
export async function GET(request: Request, ctx: RouteContext<"/api/events/[id]/calendar">) {
  const { id } = await ctx.params;
  const event = eventIdSchema.safeParse(id).success ? await findEventById(getDb(), id) : null;
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });
  return new Response(icsFile(event, new URL(eventPath(id), appBaseUrl(request)).href, new Date()), {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      // Inline, so that an iPhone offers to add it instead of saving a file.
      "content-disposition": 'inline; filename="event.ics"',
    },
  });
}
