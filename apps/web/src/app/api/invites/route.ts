import { formatWhen } from "@/components/event-format";
import { emailConfigured, sendEmail } from "@/lib/email";
import { CLOSED_EVENT_NOTICE, formatPlace, inviteEventState } from "@/lib/invite-event";
import {
  EMAIL_NOT_CONFIGURED,
  createInviteSchema,
  inviteEmail,
  inviteText,
  inviteUrl,
  smsHref,
  type PreparedInvite,
} from "@/lib/invite-links";
import { appBaseUrl, getSessionUser } from "@/lib/invite-session";
import { createEmailInvites, deleteInvite, getInviteEvent, markShared, prepareInvite } from "@/lib/invites";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to send invites" }, { status: 401 });

  const parsed = createInviteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid invite request" }, { status: 400 });
  const body = parsed.data;

  const event = body.eventId ? await getInviteEvent(body.eventId) : null;
  if (body.eventId && !event) return Response.json({ error: "Event not found" }, { status: 404 });
  const state = event ? inviteEventState(event, new Date()) : "open";
  if (state !== "open") return Response.json({ error: CLOSED_EVENT_NOTICE[state] }, { status: 409 });
  const title = event?.title ?? null;
  const base = appBaseUrl(request);

  if (body.channel === "email") {
    if (!emailConfigured) return Response.json({ error: EMAIL_NOT_CONFIGURED }, { status: 503 });
    const recipients = [...new Set(body.recipients.map((r) => r.toLowerCase()))];
    const created = await createEmailInvites({ inviterId: user.id, event, recipients });
    if (!created.invites) return Response.json({ error: created.limit }, { status: 429 });

    const results: { recipient: string; sent: boolean }[] = [];
    // One after another: Resend refuses more than 10 requests a second across the whole site.
    for (const { id, sendId, token, recipient } of created.invites) {
      try {
        const msg = inviteEmail({
          inviterName: user.name,
          eventTitle: title,
          when: event && formatWhen(event.startsAt.toISOString()),
          where: event && formatPlace(event),
          url: inviteUrl(base, token),
        });
        await sendEmail({ to: recipient, ...msg });
      } catch {
        await deleteInvite({ id, sendId }); // nobody received it
        results.push({ recipient, sent: false });
        continue;
      }
      await markShared(token, user.id, "email");
      results.push({ recipient, sent: true });
    }
    return Response.json({ results });
  }

  // Sharing and texting happen on the phone, so there is no recipient to record.
  const { token } = await prepareInvite(user.id, event);
  const url = inviteUrl(base, token);
  const text = inviteText({ inviterName: user.name, eventTitle: title, url });
  return Response.json({ token, url, text, smsHref: smsHref(text) } satisfies PreparedInvite);
}
