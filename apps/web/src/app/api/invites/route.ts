import { emailConfigured, sendEmail } from "@/lib/email";
import { CLOSED_EVENT_NOTICE, inviteEventState } from "@/lib/invite-event";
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
import { createEmailInvite, deleteInvite, getInviteEvent, markShared, prepareInvite } from "@/lib/invites";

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
    const results = await Promise.all(
      [...new Set(body.recipients.map((r) => r.toLowerCase()))].map(async (recipient) => {
        const invite = await createEmailInvite({ inviterId: user.id, event, recipient });
        try {
          const msg = inviteEmail({
            inviterName: user.name,
            eventTitle: title,
            url: inviteUrl(base, invite.token),
          });
          await sendEmail({ to: recipient, ...msg });
        } catch {
          await deleteInvite(invite.id); // nobody received it
          return { recipient, sent: false as const };
        }
        await markShared(invite.token, user.id, "email");
        return { recipient, sent: true as const };
      }),
    );
    return Response.json({ results });
  }

  // Sharing and texting happen on the phone, so there is no recipient to record.
  const { token } = await prepareInvite(user.id, event);
  const url = inviteUrl(base, token);
  const text = inviteText({ inviterName: user.name, eventTitle: title, url });
  return Response.json({ token, url, text, smsHref: smsHref(text) } satisfies PreparedInvite);
}
