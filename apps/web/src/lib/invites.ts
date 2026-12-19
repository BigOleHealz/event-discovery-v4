import "server-only";
import { and, eq, isNull, ne, schema, sql } from "@event-discovery/db";
import { getDb } from "./db";
import { generateInviteToken } from "./invite-links";

const { invites, rsvps, events, user } = schema;

export async function createInvite(input: {
  inviterId: string;
  channel: "email" | "sms" | "link";
  eventId?: string;
  recipient?: string;
}) {
  const [row] = await getDb()
    .insert(invites)
    .values({
      token: generateInviteToken(),
      inviterId: input.inviterId,
      eventId: input.eventId ?? null,
      channel: input.channel,
      recipient: input.recipient ?? null,
    })
    .returning();
  return row;
}

export async function deleteInvite(id: string) {
  await getDb().delete(invites).where(eq(invites.id, id));
}

export async function eventTitle(eventId: string): Promise<string | null> {
  const [row] = await getDb().select({ title: events.title }).from(events).where(eq(events.id, eventId));
  return row?.title ?? null;
}

export async function getInviteByToken(token: string) {
  const [row] = await getDb()
    .select({
      id: invites.id,
      inviterId: invites.inviterId,
      inviterName: user.name,
      eventId: invites.eventId,
      eventTitle: events.title,
      acceptedAt: invites.acceptedAt,
    })
    .from(invites)
    .innerJoin(user, eq(user.id, invites.inviterId))
    .leftJoin(events, eq(events.id, invites.eventId))
    .where(eq(invites.token, token));
  return row ?? null;
}

/** First view of an invite by someone other than its sender. */
export async function markOpened(id: string, viewerId?: string) {
  await getDb()
    .update(invites)
    .set({ openedAt: new Date() })
    .where(and(eq(invites.id, id), isNull(invites.openedAt), viewerId ? ne(invites.inviterId, viewerId) : undefined));
}

export type AcceptResult = "accepted" | "already" | "own-invite" | "not-found";

/**
 * Records that `userId` accepted the invite. The first acceptor is stored on the
 * invite. For event invites with `rsvp`, also marks the user "going" and ties the
 * RSVP to the invite, so the inviter's "people brought" count includes them.
 * A shared link used by several people still counts every RSVP.
 */
export async function acceptInvite(token: string, userId: string, rsvp: boolean): Promise<AcceptResult> {
  const db = getDb();
  const invite = await getInviteByToken(token);
  if (!invite) return "not-found";
  if (invite.inviterId === userId) return "own-invite";

  const claimed = await db
    .update(invites)
    .set({ acceptedAt: new Date(), acceptedUserId: userId })
    .where(and(eq(invites.id, invite.id), isNull(invites.acceptedAt)))
    .returning({ id: invites.id });

  if (rsvp && invite.eventId) {
    await db
      .insert(rsvps)
      .values({ userId, eventId: invite.eventId, status: "going", inviteId: invite.id })
      .onConflictDoUpdate({
        target: [rsvps.userId, rsvps.eventId],
        // Keep the first invite that brought them; upgrade "interested" to "going".
        set: { status: "going", inviteId: sql`coalesce(${rsvps.inviteId}, ${invite.id})` },
      });
  }
  return claimed.length > 0 ? "accepted" : "already";
}

export async function getInviteStats(userId: string) {
  const db = getDb();
  const [totals] = await db
    .select({
      sent: sql<number>`count(*)::int`,
      opened: sql<number>`count(${invites.openedAt})::int`,
      accepted: sql<number>`count(${invites.acceptedAt})::int`,
    })
    .from(invites)
    .where(eq(invites.inviterId, userId));

  const brought = await db
    .select({
      eventId: events.id,
      title: events.title,
      startsAt: events.startsAt,
      people: sql<number>`count(distinct ${rsvps.userId})::int`,
    })
    .from(rsvps)
    .innerJoin(invites, eq(invites.id, rsvps.inviteId))
    .innerJoin(events, eq(events.id, rsvps.eventId))
    .where(and(eq(invites.inviterId, userId), eq(rsvps.status, "going")))
    .groupBy(events.id, events.title, events.startsAt)
    .orderBy(events.startsAt);

  return {
    sent: totals?.sent ?? 0,
    opened: totals?.opened ?? 0,
    accepted: totals?.accepted ?? 0,
    broughtTotal: brought.reduce((n, b) => n + b.people, 0),
    brought: brought.map((b) => ({ ...b, startsAt: b.startsAt.toISOString() })),
  };
}
