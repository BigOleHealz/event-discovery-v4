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

export function inviteEmail(input: InviteMessageInput): { subject: string; html: string; text: string } {
  const subject = input.eventTitle
    ? `${input.inviterName} invited you to ${input.eventTitle}`
    : `${input.inviterName} invited you to Event Discovery`;
  const what = input.eventTitle ? `<strong>${escapeHtml(input.eventTitle)}</strong>` : "Event Discovery";
  const html = `<p>${escapeHtml(input.inviterName)} invited you to ${what}.</p><p><a href="${escapeHtml(input.url)}">Open your invite</a></p>`;
  return { subject, html, text: inviteText(input) };
}

export const createInviteSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("email"),
    eventId: z.uuid().optional(),
    recipients: z.array(z.email()).min(1).max(10),
  }),
  z.object({ channel: z.literal("sms"), eventId: z.uuid().optional() }),
  z.object({ channel: z.literal("link"), eventId: z.uuid().optional() }),
]);

export type CreateInvite = z.infer<typeof createInviteSchema>;
