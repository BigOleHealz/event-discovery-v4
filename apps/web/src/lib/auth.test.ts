import { eq, inArray, schema, sql, toPoint } from "@event-discovery/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "./db";

const { account, events, invites, rsvps, session, user, userArtists, userCategoryPrefs } = schema;

const BASE = "http://localhost:3000";
const run = crypto.randomUUID();
const email = `ana-${run}@example.test`;

const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** What Google answers when the site trades a sign-in code for tokens. */
const googleTokens = () => ({
  access_token: "readable-access-token",
  refresh_token: "readable-refresh-token",
  id_token: `${encode({ alg: "RS256" })}.${encode({
    iss: "https://accounts.google.com",
    aud: "test-client",
    sub: `google-${run}`,
    email,
    email_verified: true,
    name: "Ana",
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.signature`,
  expires_in: 3600,
  token_type: "Bearer",
  scope: "openid email profile",
});

// Needs a migrated and seeded database, as in CI. Signs in through the real routes, with only Google faked.
describe.skipIf(!process.env.DATABASE_URL)("accounts", () => {
  let auth: ReturnType<typeof import("./auth").getAuth>;
  const sam = `sam-${run}`;
  const eventId = crypto.randomUUID();

  beforeAll(async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
    vi.stubEnv("BETTER_AUTH_URL", BASE);
    vi.stubEnv("BETTER_AUTH_SECRET", "test-only-secret-that-is-long-enough");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) return Response.json(googleTokens());
      throw new Error(`Unexpected request to ${url}`);
    });
    auth = (await import("./auth")).getAuth();

    await getDb().insert(user).values({ id: sam, name: "Sam", email: `${sam}@example.test` });
    await getDb().insert(events).values({
      id: eventId,
      title: "Test market",
      categoryId: "music",
      startsAt: new Date(Date.now() + 86_400_000),
      location: toPoint(-75.16, 39.95),
      dedupeKey: run,
    });
  });
  afterAll(async () => {
    const db = getDb();
    await db.delete(user).where(inArray(user.email, [email, `${sam}@example.test`]));
    await db.delete(events).where(eq(events.id, eventId));
    await db.$client.end();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const post = (path: string, body: object, cookie = "") =>
    auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: BASE, cookie },
        body: JSON.stringify(body),
      }),
    );
  const cookiesOf = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  /** Returns the signed-in browser's cookies. */
  async function signIn() {
    const start = await post("/sign-in/social", { provider: "google", callbackURL: "/" });
    const state = new URL((await start.json()).url).searchParams.get("state");
    const done = await auth.handler(
      new Request(`${BASE}/api/auth/callback/google?code=abc&state=${state}`, { headers: { cookie: cookiesOf(start) } }),
    );
    expect(done.headers.get("location")).not.toContain("error");
    return cookiesOf(done);
  }
  const whoIs = async (cookie: string) => (await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user;
  const findAccount = async (userId: string) =>
    (await getDb().select().from(account).where(eq(account.userId, userId)))[0];
  const NO_TOKENS = {
    accessToken: null,
    refreshToken: null,
    idToken: null,
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
  };

  it("never stores Google's tokens, and clears older ones on the next sign-in", async () => {
    const first = await signIn();
    const ana = (await whoIs(first))!;
    expect(ana.email).toBe(email);
    expect(await findAccount(ana.id)).toMatchObject({ accountId: `google-${run}`, ...NO_TOKENS });

    await getDb().update(account).set({ accessToken: "old", idToken: "old" }).where(eq(account.userId, ana.id));
    const second = await signIn();
    expect((await whoIs(second))?.id).toBe(ana.id);
    expect(await findAccount(ana.id)).toMatchObject(NO_TOKENS);

    await post("/sign-out", {}, second);
    expect(await whoIs(second)).toBeUndefined();
    expect((await whoIs(first))?.id).toBe(ana.id);
  });

  it("needs a signed-in person to delete an account", async () => {
    expect((await post("/delete-user", {})).status).toBe(401);
  });

  it("deletes everything about the person and keeps what belongs to friends", async () => {
    const db = getDb();
    const cookie = await signIn();
    const { id } = (await whoIs(cookie))!;
    // Signed in long ago: they can still delete.
    await db.update(session).set({ createdAt: new Date(Date.now() - 5 * 86_400_000) }).where(eq(session.userId, id));

    const invite = (inviterId: string, more: Partial<typeof invites.$inferInsert>) => ({
      id: crypto.randomUUID(),
      token: crypto.randomUUID(),
      inviterId,
      eventId,
      channel: "email" as const,
      ...more,
    });
    const fromAna = invite(id, { recipient: `${sam}@example.test`, acceptedUserId: sam, acceptedAt: new Date() });
    const toAna = invite(sam, { recipient: email.toUpperCase(), acceptedUserId: id, acceptedAt: new Date() });
    const toBen = invite(sam, { recipient: `ben-${run}@example.test` });
    await db.insert(invites).values([fromAna, toAna, toBen]);
    await db.insert(rsvps).values([
      { userId: id, eventId, status: "going", inviteId: toAna.id },
      { userId: sam, eventId, status: "going", inviteId: fromAna.id },
    ]);
    await db.insert(userCategoryPrefs).values({ userId: id, categoryId: "music" });
    await db.insert(userArtists).values({ userId: id, artistKey: "low cut connie", name: "Low Cut Connie" });

    const response = await post("/delete-user", {}, cookie);
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().join()).toMatch(/session_token=;.*Max-Age=0/i);
    expect(await whoIs(cookie)).toBeUndefined();

    // Every table, so that one added later without `on delete cascade` fails here.
    const tables = await db.execute<{ name: string }>(
      sql`select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    expect(tables.map((t) => t.name)).toContain("rsvps");
    for (const { name } of tables) {
      const [{ left }] = await db.execute<{ left: number }>(sql`
        select count(*)::int as left from ${sql.identifier(name)} t
        where strpos(lower(t::text), ${id.toLowerCase()}) > 0 or strpos(lower(t::text), ${email}) > 0`);
      expect({ name, left }).toEqual({ name, left: 0 });
    }

    const samRsvps = await db.select().from(rsvps).where(eq(rsvps.userId, sam));
    expect(samRsvps).toMatchObject([{ eventId, status: "going", inviteId: null }]);
    const samInvites = await db.select().from(invites).where(eq(invites.inviterId, sam));
    expect(samInvites).toHaveLength(2);
    expect(samInvites.find((i) => i.id === toAna.id)).toMatchObject({ recipient: null, acceptedUserId: null });
    expect(samInvites.find((i) => i.id === toAna.id)?.acceptedAt).toBeTruthy();
    expect(samInvites.find((i) => i.id === toBen.id)?.recipient).toBe(toBen.recipient);
  });
});
