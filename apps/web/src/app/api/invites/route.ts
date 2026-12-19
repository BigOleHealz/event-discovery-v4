import { emailConfigured, sendEmail } from "@/lib/email";
import { createInviteSchema, inviteEmail, inviteText, inviteUrl, smsHref } from "@/lib/invite-links";
import { appBaseUrl, getSessionUser } from "@/lib/invite-session";
import { createInvite, deleteInvite, eventTitle } from "@/lib/invites";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to send invites" }, { status: 401 });

  const parsed = createInviteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid invite request" }, { status: 400 });
  const body = parsed.data;

  const title = body.eventId ? await eventTitle(body.eventId) : null;
  if (body.eventId && !title) return Response.json({ error: "Event not found" }, { status: 404 });
  const base = appBaseUrl(request);

  if (body.channel === "email") {
    if (!emailConfigured) {
      return Response.json({ error: "Email invites are not configured (RESEND_API_KEY)" }, { status: 503 });
    }
    const results = await Promise.all(
      [...new Set(body.recipients.map((r) => r.toLowerCase()))].map(async (recipient) => {
        const invite = await createInvite({
          inviterId: user.id,
          channel: "email",
          eventId: body.eventId,
          recipient,
        });
        try {
          const msg = inviteEmail({
            inviterName: user.name,
            eventTitle: title,
            url: inviteUrl(base, invite.token),
          });
          await sendEmail({ to: recipient, ...msg });
          return { recipient, sent: true as const };
        } catch {
          await deleteInvite(invite.id); // don't count an invite nobody received
          return { recipient, sent: false as const };
        }
      }),
    );
    return Response.json({ results });
  }

  // SMS goes through the phone's share sheet, so there is no recipient to record.
  const invite = await createInvite({ inviterId: user.id, channel: body.channel, eventId: body.eventId });
  const url = inviteUrl(base, invite.token);
  const text = inviteText({ inviterName: user.name, eventTitle: title, url });
  return Response.json({ url, text, smsHref: smsHref(text) });
}
