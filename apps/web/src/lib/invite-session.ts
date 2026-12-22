import "server-only";
import { headers } from "next/headers";
import { getAuth } from "./auth";

export async function getSessionUser() {
  const requestHeaders = await headers();
  // Preview deploys have no database, so nobody can be signed in there.
  if (!process.env.DATABASE_URL) return null;
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  return session?.user ?? null;
}

export function appBaseUrl(request: Request): string {
  return process.env.BETTER_AUTH_URL ?? new URL(request.url).origin;
}
