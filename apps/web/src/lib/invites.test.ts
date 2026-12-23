import { eq, getRsvp, inArray, schema, toPoint } from "@event-discovery/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "./db";
import {
  acceptInvite,
  createEmailInvites,
  deleteInvite,
  getInviteByToken,
  getInviteStats,
  markOpened,
  markShared,
  prepareInvite,
} from "./invites";
import { EMAILS_PER_PERSON, EMAILS_PER_SITE } from "./invite-links";

const { events, inviteEmailSends, invites, user } = schema;

// Needs a migrated and seeded database, as in CI.
describe.skipIf(!process.env.DATABASE_URL)("invites", () => {
  const run = crypto.randomUUID();
  const [sam, ana, ben] = ["sam", "ana", "ben"].map((n) => `${n}-${run}`);
  const event = { id: crypto.randomUUID(), title: "Test market" };

  beforeAll(async () => {
    await getDb()
      .insert(user)
      .values([sam, ana, ben].map((id) => ({ id, name: id, email: `${id}@example.test` })));
  });
  beforeEach(async () => {
    const db = getDb();
    await db.delete(invites).where(inArray(invites.inviterId, [sam, ana, ben]));
    await db.delete(inviteEmailSends);
    await db.delete(events).where(eq(events.id, event.id));
    await db.insert(events).values({
      ...event,
      categoryId: "music",
      startsAt: new Date(Date.now() + 86_400_000),
      location: toPoint(-75.16, 39.95),
      dedupeKey: run,
    });
  });
  afterAll(async () => {
    const db = getDb();
    await db.delete(user).where(inArray(user.id, [sam, ana, ben]));
    await db.delete(events).where(eq(events.id, event.id));
    await db.$client.end();
  });

  const shared = async () => {
    const { token } = await prepareInvite(sam, event);
    await markShared(token, sam, "link");
    return token;
  };
  const setEvent = (set: Partial<typeof events.$inferInsert>) =>
    getDb().update(events).set(set).where(eq(events.id, event.id));

  it("reuses an unshared link and doesn't count it as sent", async () => {
    const both = await Promise.all([prepareInvite(sam, event), prepareInvite(sam, event)]);
    expect(both[0].token).toBe(both[1].token);
    expect((await prepareInvite(sam, null)).token).not.toBe(both[0].token);
    expect((await getInviteStats(sam)).sent).toBe(0);
  });

  it("counts a link once it is shared, then prepares a new one", async () => {
    const token = await shared();
    await markShared(token, sam, "sms"); // a repeat changes nothing
    expect((await getInviteStats(sam)).sent).toBe(1);
    expect((await prepareInvite(sam, event)).token).not.toBe(token);
  });

  it("only lets the inviter mark a link shared", async () => {
    const { token } = await prepareInvite(sam, event);
    expect(await markShared(token, ana, "link")).toBe(false);
    expect((await getInviteStats(sam)).sent).toBe(0);
  });

  it("doesn't hand a link that someone has seen to a second friend", async () => {
    const { token } = await prepareInvite(sam, event);
    await markOpened((await getInviteByToken(token))!.id);
    expect((await prepareInvite(sam, event)).token).not.toBe(token);
  });

  it("marks a friend going, and counts repeats once", async () => {
    const token = await shared();
    expect(await acceptInvite(token, ana, true)).toBe("accepted");
    expect(await acceptInvite(token, ana, true)).toBe("already");
    expect(await getRsvp(getDb(), ana, event.id)).toBe("going");
    expect(await getInviteStats(sam)).toMatchObject({ sent: 1, accepted: 1, broughtTotal: 1 });
  });

  it("counts everyone who uses the same link", async () => {
    const token = await shared();
    await acceptInvite(token, ana, true);
    expect(await acceptInvite(token, ben, true)).toBe("already");
    expect(await getInviteStats(sam)).toMatchObject({ sent: 1, accepted: 1, broughtTotal: 2 });
  });

  it("ignores the inviter opening or accepting their own link", async () => {
    const token = await shared();
    await markOpened((await getInviteByToken(token))!.id, sam);
    expect(await acceptInvite(token, sam, true)).toBe("own-invite");
    expect(await getInviteStats(sam)).toMatchObject({ sent: 1, opened: 0, accepted: 0, broughtTotal: 0 });
  });

  it("counts an accepted link as sent even if sharing was never reported", async () => {
    const { token } = await prepareInvite(sam, event);
    await acceptInvite(token, ana, true);
    expect(await getInviteStats(sam)).toMatchObject({ sent: 1, accepted: 1 });
  });

  it("records nothing for past, cancelled and deleted events", async () => {
    const token = await shared();
    await setEvent({ status: "cancelled" });
    expect(await acceptInvite(token, ana, true)).toBe("event-closed");
    await setEvent({ status: "scheduled", endsAt: new Date(Date.now() - 1000) });
    expect(await acceptInvite(token, ana, true)).toBe("event-closed");
    await getDb().delete(events).where(eq(events.id, event.id));
    expect(await acceptInvite(token, ana, true)).toBe("event-closed");
    expect((await getInviteByToken(token))?.eventTitle).toBe(event.title);
    expect(await getInviteStats(sam)).toMatchObject({ accepted: 0, broughtTotal: 0 });
  });

  it("keeps the event on an invite after its venue stops listing it", async () => {
    const token = await shared();
    await acceptInvite(token, ana, true);
    await setEvent({ status: "unlisted" });
    expect((await getInviteByToken(token))?.event).toMatchObject({ title: event.title, status: "unlisted" });
    expect(await getInviteStats(sam)).toMatchObject({ accepted: 1, broughtTotal: 1 });
    expect(await acceptInvite(token, ben, true)).toBe("event-closed");
  });

  const addresses = (n: number) => Array.from({ length: n }, (_, i) => `friend${i}@example.test`);
  const email = (inviterId: string, n: number) => createEmailInvites({ inviterId, event, recipients: addresses(n) });

  it("stops one person at the daily email limit, all or nothing", async () => {
    await shared(); // links don't count
    const first = await email(sam, EMAILS_PER_PERSON - 1);
    expect(first.invites).toHaveLength(EMAILS_PER_PERSON - 1);
    expect((await email(sam, 2)).limit).toContain("1 more friend");
    expect((await email(ana, 2)).invites).toHaveLength(2);
    await deleteInvite(first.invites![0]); // a failed send gives its place back
    expect((await email(sam, 2)).invites).toHaveLength(2);
    expect((await email(sam, 1)).limit).toContain("which is the limit");
    const yesterday = new Date(Date.now() - 25 * 3_600_000);
    await getDb().update(invites).set({ createdAt: yesterday }).where(eq(invites.inviterId, sam));
    expect((await email(sam, 1)).invites).toHaveLength(1);
  });

  it("doesn't let two requests at once pass the limit together", async () => {
    const n = EMAILS_PER_PERSON / 2 + 1;
    const both = await Promise.all([email(sam, n), email(sam, n)]);
    expect(both.filter((r) => r.limit)).toHaveLength(1);
  });

  it("stops everyone at the site's daily email limit", async () => {
    await getDb().insert(inviteEmailSends).values(addresses(EMAILS_PER_SITE - 1).map(() => ({})));
    const last = await email(sam, 1);
    expect((await email(sam, 1)).limit).toContain("today");
    await deleteInvite(last.invites![0]); // a failed send gives its place back
    expect((await email(ana, 1)).invites).toHaveLength(1);

    await getDb().update(inviteEmailSends).set({ sentAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await email(sam, 1)).invites).toHaveLength(1);
    expect(await getDb().$count(inviteEmailSends)).toBe(1); // older ones aren't kept
  });

  it("still counts emails from an account that was deleted", async () => {
    const leaver = `leaver-${run}`;
    await getDb().insert(user).values({ id: leaver, name: leaver, email: `${leaver}@example.test` });
    await email(leaver, 2);
    await getDb().insert(inviteEmailSends).values(addresses(EMAILS_PER_SITE - 3).map(() => ({})));
    await getDb().delete(user).where(eq(user.id, leaver));
    expect((await email(sam, 2)).limit).toContain("today");
    expect((await email(sam, 1)).invites).toHaveLength(1);
  });

  it("doesn't reuse a deleted event's link to invite someone to the app", async () => {
    const { token } = await prepareInvite(sam, event);
    await getDb().delete(events).where(eq(events.id, event.id));
    expect((await prepareInvite(sam, null)).token).not.toBe(token);
  });
});
