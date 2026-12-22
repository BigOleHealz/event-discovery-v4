import { randomBytes } from "node:crypto";
import { z } from "zod";

/** Unguessable, URL-safe token for a tracked invite link (128 bits). */
export function generateInviteToken(): string {
  return randomBytes(16).toString("base64url");
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function inviteUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/invite/${token}`;
}

export type InviteMessageInput = {
  inviterName: string;
  eventTitle?: string | null;
  url: string;
};

export function inviteText({ inviterName, eventTitle, url }: InviteMessageInput): string {
  const what = eventTitle ? `to ${eventTitle}` : "to find events near you";
  return `${inviterName} invited you ${what}: ${url}`;
}

/** `sms:` link that opens the phone's messaging app with the text prefilled. */
export function smsHref(text: string, phone?: string): string {
  // `?&body=` is the form that works on both iOS and Android.
  return `sms:${phone ? phone.replace(/[^\d+]/g, "") : ""}?&body=${encodeURIComponent(text)}`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** `when` and `where` are ready to show. Spell the date out: "Today" is wrong by the time it is read. */
export type InviteEmailInput = InviteMessageInput & { when?: string | null; where?: string | null };

export function inviteEmail(input: InviteEmailInput): { subject: string; html: string; text: string } {
  const subject = input.eventTitle
    ? `${input.inviterName} invited you to ${input.eventTitle}`
    : `${input.inviterName} invited you to Event Discovery`;
  const what = input.eventTitle ? `<strong>${escapeHtml(input.eventTitle)}</strong>` : "Event Discovery";
  const details = [input.when, input.where].filter((d) => d != null);
  const why = `You got this email because ${input.inviterName} entered your address to invite you. You haven't been added to a mailing list.`;
  const html = [
    `<p>${escapeHtml(input.inviterName)} invited you to ${what}.</p>`,
    details.length > 0 && `<p>${details.map(escapeHtml).join("<br>")}</p>`,
    `<p><a href="${escapeHtml(input.url)}">Open your invite</a></p>`,
    `<p><small>${escapeHtml(why)}</small></p>`,
  ]
    .filter(Boolean)
    .join("");
  const text = [inviteText(input), details.join("\n"), why].filter(Boolean).join("\n\n");
  return { subject, html, text };
}

export const EMAIL_NOT_CONFIGURED = "Email invites aren't set up on this site yet. Share the link or text it instead.";

/** Most invite emails in any 24 hours. Resend's free plan stops at 100 a day for the whole site. */
export const EMAILS_PER_PERSON = 20;
export const EMAILS_PER_SITE = 90;

/** Why the emails weren't sent: how many the person has left, or "site" when everyone's are used up. */
export function emailLimitMessage(left: number | "site"): string {
  const instead = "Share the link or text it instead.";
  if (left === "site") return `We can't send that many more invite emails today. ${instead}`;
  if (left <= 0) return `You've sent ${EMAILS_PER_PERSON} invite emails in the last day, which is the limit. ${instead}`;
  return `You can email ${left} more ${left === 1 ? "friend" : "friends"} today, so nothing was sent. Remove some addresses, or share the link instead.`;
}

export const createInviteSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("email"),
    eventId: z.uuid().optional(),
    recipients: z.array(z.email()).min(1).max(10),
  }),
  // A link prepared for the share menu or the texting app. It counts as sent once it is marked shared.
  z.object({ channel: z.literal("link"), eventId: z.uuid().optional() }),
]);

export const markSharedSchema = z.object({ channel: z.enum(["sms", "link"]) });

/** What preparing a link returns: everything needed to share it on the tap, with no further request. */
export type PreparedInvite = { token: string; url: string; text: string; smsHref: string };

export type CreateInvite = z.infer<typeof createInviteSchema>;
