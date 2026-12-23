import "server-only";
import { and, desc, eq, gt, isNotNull, isNull, lte, ne, schema, sql } from "@event-discovery/db";
import { getDb } from "./db";
import { inviteEventState, type InviteEvent } from "./invite-event";
import { EMAILS_PER_PERSON, EMAILS_PER_SITE, emailLimitMessage, generateInviteToken } from "./invite-links";

const { inviteEmailSends, invites, rsvps, events, user, venues } = schema;

type EventRef = Pick<InviteEvent, "id" | "title">;

/**
 * Records one invite per address, ready to be emailed, or none and a `limit` message when that
 * would go over a daily limit. Call `deleteInvite` when an email fails, so that it isn't counted.
 */
export async function createEmailInvites(input: { inviterId: string; event: EventRef | null; recipients: string[] }) {
  const { inviterId, event, recipients } = input;
  return getDb().transaction(async (tx) => {
    // One request at a time, or two at once could both fit under the same limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('invite-email-limit'))`);
    const dayAgo = sql`now() - interval '24 hours'`;
    await tx.delete(inviteEmailSends).where(lte(inviteEmailSends.sentAt, dayAgo));
    // The site's count holds nothing about people, so it survives a deleted account. A person's own count doesn't:
    // that would mean remembering them after they asked to be forgotten.
    const siteUsed = await tx.$count(inviteEmailSends);
    const personUsed = await tx.$count(
      invites,
      and(eq(invites.channel, "email"), eq(invites.inviterId, inviterId), gt(invites.createdAt, dayAgo)),
    );
    const personLeft = EMAILS_PER_PERSON - personUsed;
    if (recipients.length > personLeft) return { limit: emailLimitMessage(personLeft) };
    if (recipients.length > EMAILS_PER_SITE - siteUsed) return { limit: emailLimitMessage("site") };

    const created = await tx
      .insert(invites)
      .values(
        recipients.map((recipient) => ({
          token: generateInviteToken(),
          inviterId,
          eventId: event?.id ?? null,
          eventTitle: event?.title ?? null,
          channel: "email" as const,
          recipient,
        })),
      )
      .returning({ id: invites.id, token: invites.token, recipient: invites.recipient });
    const sends = await tx
      .insert(inviteEmailSends)
      .values(created.map(() => ({})))
      .returning({ id: inviteEmailSends.id });
    // `sendId` is only ever held by this request: storing it with the invite would tie the two together.
    return { invites: created.map((i, n) => ({ ...i, recipient: i.recipient!, sendId: sends[n]!.id })) };
  });
}

/** For an invite whose email failed: gives its place under both limits back. */
export async function deleteInvite({ id, sendId }: { id: string; sendId: string }) {
  await getDb().transaction(async (tx) => {
    await tx.delete(invites).where(eq(invites.id, id));
    await tx.delete(inviteEmailSends).where(eq(inviteEmailSends.id, sendId));
  });
}

/** Removes an address from the invites friends emailed to it. The invites stay, so friends' counts don't change. */
export async function forgetInvitedAddress(email: string) {
  await getDb()
    .update(invites)
    .set({ recipient: null })
    .where(eq(sql`lower(${invites.recipient})`, email.toLowerCase()));
}

/**
 * A link that is ready to share but not yet counted as sent. Returns the person's
 * unused link for the same event when they have one, so opening the invite screen
 * again and again doesn't pile up rows.
 */
export async function prepareInvite(inviterId: string, event: EventRef | null): Promise<{ token: string }> {
  return getDb().transaction(async (tx) => {
    // Two screens opening at once must not both find nothing and create a link each.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invite:${inviterId}:${event?.id ?? ""}`}))`);
    const [unused] = await tx
      .select({ token: invites.token })
      .from(invites)
      .where(
        and(
          eq(invites.inviterId, inviterId),
          // A title without an event is an invite to a deleted event, not one to the app.
          event ? eq(invites.eventId, event.id) : and(isNull(invites.eventId), isNull(invites.eventTitle)),
          ne(invites.channel, "email"),
          isNull(invites.sharedAt),
          // Someone has already seen it, so a second friend needs their own.
          isNull(invites.openedAt),
        ),
      )
      .orderBy(desc(invites.createdAt))
      .limit(1);
    if (unused) return unused;
    const [created] = await tx
      .insert(invites)
      .values({
        token: generateInviteToken(),
        inviterId,
        eventId: event?.id ?? null,
        eventTitle: event?.title ?? null,
        channel: "link",
      })
      .returning({ token: invites.token });
    return created;
  });
}

/** Counts the inviter's link as sent. Repeats keep the first time. False when the link isn't theirs. */
export async function markShared(token: string, inviterId: string, channel: "email" | "sms" | "link"): Promise<boolean> {
  const rows = await getDb()
    .update(invites)
    .set({
      channel: sql`case when ${invites.sharedAt} is null then ${channel}::invite_channel else ${invites.channel} end`,
      sharedAt: sql`coalesce(${invites.sharedAt}, now())`,
    })
    .where(and(eq(invites.token, token), eq(invites.inviterId, inviterId)))
    .returning({ id: invites.id });
  return rows.length > 0;
}

const eventColumns = {
  id: events.id,
  title: events.title,
  startsAt: events.startsAt,
  endsAt: events.endsAt,
  status: events.status,
  priceMin: events.priceMin,
  priceMax: events.priceMax,
  venueName: venues.name,
  venueAddress: venues.address,
  venueCity: venues.city,
  lat: sql<number>`ST_Y(${events.location})`,
  lng: sql<number>`ST_X(${events.location})`,
};

export async function getInviteEvent(eventId: string): Promise<InviteEvent | null> {
  const [row] = await getDb()
    .select(eventColumns)
    .from(events)
    .leftJoin(venues, eq(venues.id, events.venueId))
    .where(eq(events.id, eventId));
  return row ?? null;
}

export async function getInviteByToken(token: string) {
  const [row] = await getDb()
    .select({
      id: invites.id,
      inviterId: invites.inviterId,
      inviterName: user.name,
      eventId: invites.eventId,
      /** Set with a null `eventId` when the event has since been deleted. */
      eventTitle: invites.eventTitle,
      acceptedUserId: invites.acceptedUserId,
    })
    .from(invites)
    .innerJoin(user, eq(user.id, invites.inviterId))
    .where(eq(invites.token, token));
  if (!row) return null;
  return { ...row, event: row.eventId ? await getInviteEvent(row.eventId) : null };
}

/** First view of an invite by someone other than its sender. */
export async function markOpened(id: string, viewerId?: string) {
  await getDb()
    .update(invites)
    .set({ openedAt: new Date() })
    .where(and(eq(invites.id, id), isNull(invites.openedAt), viewerId ? ne(invites.inviterId, viewerId) : undefined));
}

export type AcceptResult = "accepted" | "already" | "own-invite" | "not-found" | "event-closed";

/**
 * Records that `userId` accepted the invite. The first acceptor is stored on the
 * invite. For event invites with `rsvp`, also marks the user "going" and ties the
 * RSVP to the invite, so the inviter's "people brought" count includes them.
 * A shared link used by several people still counts every RSVP. Nothing is recorded
 * when `rsvp` is asked for an event that is over, called off or deleted.
 */
export async function acceptInvite(token: string, userId: string, rsvp: boolean): Promise<AcceptResult> {
  const invite = await getInviteByToken(token);
  if (!invite) return "not-found";
  if (invite.inviterId === userId) return "own-invite";
  const { event } = invite;
  if (rsvp && (event ? inviteEventState(event, new Date()) !== "open" : invite.eventTitle !== null)) return "event-closed";

  return getDb().transaction(async (tx) => {
    const claimed = await tx
      .update(invites)
      .set({
        acceptedAt: new Date(),
        acceptedUserId: userId,
        // A friend has it, so it was sent, even if the phone never got to tell us.
        sharedAt: sql`coalesce(${invites.sharedAt}, now())`,
      })
      .where(and(eq(invites.id, invite.id), isNull(invites.acceptedAt)))
      .returning({ id: invites.id });

    if (rsvp && event) {
      await tx
        .insert(rsvps)
        .values({ userId, eventId: event.id, status: "going", inviteId: invite.id })
        .onConflictDoUpdate({
          target: [rsvps.userId, rsvps.eventId],
          // Keep the first invite that brought them; upgrade "interested" to "going".
          set: { status: "going", inviteId: sql`coalesce(${rsvps.inviteId}, ${invite.id})` },
        });
    }
    return claimed.length > 0 ? "accepted" : "already";
  });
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
    // Links that were prepared but never shared don't count.
    .where(and(eq(invites.inviterId, userId), isNotNull(invites.sharedAt)));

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
