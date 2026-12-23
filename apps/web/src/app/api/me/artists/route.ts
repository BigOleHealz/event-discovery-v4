import { addUserArtist, MAX_ARTIST_NAME, MAX_ARTISTS_PER_USER, removeUserArtist } from "@event-discovery/db";
import { getDb } from "@/lib/db";
import { getSessionUser } from "@/lib/invite-session";
import { artistBodySchema } from "@/lib/personal";

/** Adds an artist the user likes. Body: `{ name: string }`. */
export async function POST(request: Request) {
  const input = await readInput(request);
  if (input instanceof Response) return input;
  if ((await addUserArtist(getDb(), input.userId, input.name)) === "full") {
    return Response.json({ error: `You can add up to ${MAX_ARTISTS_PER_USER} artists. Remove one to add another.` }, { status: 409 });
  }
  return Response.json({ ok: true });
}

/** Removes one. Body: `{ name: string }`. */
export async function DELETE(request: Request) {
  const input = await readInput(request);
  if (input instanceof Response) return input;
  await removeUserArtist(getDb(), input.userId, input.name);
  return Response.json({ ok: true });
}

async function readInput(request: Request): Promise<{ userId: string; name: string } | Response> {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to save artists you like" }, { status: 401 });
  const parsed = artistBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: `name must be 1 to ${MAX_ARTIST_NAME} characters` }, { status: 400 });
  return { userId: user.id, name: parsed.data.name };
}
