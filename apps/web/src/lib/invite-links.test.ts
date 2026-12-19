import { describe, expect, it } from "vitest";
import {
  TOKEN_PATTERN,
  createInviteSchema,
  generateInviteToken,
  inviteEmail,
  inviteText,
  inviteUrl,
  smsHref,
} from "./invite-links";

describe("invite links", () => {
  it("generates unique tokens that match the route pattern", () => {
    const a = generateInviteToken();
    expect(a).toMatch(TOKEN_PATTERN);
    expect(generateInviteToken()).not.toBe(a);
  });
  it("builds a url without double slashes", () => {
    expect(inviteUrl("https://x.test/", "abc")).toBe("https://x.test/invite/abc");
  });
  it("builds sms hrefs with an encoded body", () => {
    const href = smsHref("Hi & bye: https://x.test/invite/a", "+1 (215) 555-0100");
    expect(href).toBe("sms:+12155550100?&body=Hi%20%26%20bye%3A%20https%3A%2F%2Fx.test%2Finvite%2Fa");
  });
  it("mentions the event in text and email, and escapes html", () => {
    const input = { inviterName: "<b>Sam</b>", eventTitle: "Jazz & Co", url: "https://x.test/invite/a" };
    expect(inviteText(input)).toContain("to Jazz & Co");
    const mail = inviteEmail(input);
    expect(mail.html).not.toContain("<b>Sam");
    expect(mail.html).toContain("Jazz &#38; Co");
  });
});

describe("createInviteSchema", () => {
  it("requires valid emails, at most 10", () => {
    expect(createInviteSchema.safeParse({ channel: "email", recipients: ["nope"] }).success).toBe(false);
    expect(createInviteSchema.safeParse({ channel: "email", recipients: ["a@b.co"] }).success).toBe(true);
    const many = Array.from({ length: 11 }, (_, i) => `a${i}@b.co`);
    expect(createInviteSchema.safeParse({ channel: "email", recipients: many }).success).toBe(false);
  });
  it("accepts sms and link invites with no recipient", () => {
    expect(createInviteSchema.safeParse({ channel: "sms" }).success).toBe(true);
    expect(createInviteSchema.safeParse({ channel: "link", eventId: crypto.randomUUID() }).success).toBe(true);
  });
});
