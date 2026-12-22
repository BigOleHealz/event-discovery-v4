import { describe, expect, it } from "vitest";
import {
  TOKEN_PATTERN,
  createInviteSchema,
  emailLimitMessage,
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
  it("says when, where and why in the email, and leaves out what isn't known", () => {
    const input = { inviterName: "Sam", eventTitle: "Jazz", url: "https://x.test/invite/a" };
    const mail = inviteEmail({ ...input, when: "Sat, Dec 26, 4:00 PM", where: "Tom & Co, 1 Main St" });
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain("Sat, Dec 26, 4:00 PM");
      expect(body).toContain("because Sam entered your address");
    }
    expect(mail.html).toContain("Tom &#38; Co, 1 Main St");
    expect(mail.text).toContain("Tom & Co, 1 Main St");
    const bare = inviteEmail({ ...input, when: null, where: null });
    expect(bare.html + bare.text).not.toMatch(/null|undefined|<p><\/p>/);
  });
  it("explains each email limit", () => {
    expect(emailLimitMessage(1)).toContain("1 more friend today");
    expect(emailLimitMessage(0)).toContain("20 invite emails");
    expect(emailLimitMessage("site")).toContain("Share the link");
  });
});

describe("createInviteSchema", () => {
  it("requires valid emails, at most 10", () => {
    expect(createInviteSchema.safeParse({ channel: "email", recipients: ["nope"] }).success).toBe(false);
    expect(createInviteSchema.safeParse({ channel: "email", recipients: ["a@b.co"] }).success).toBe(true);
    const many = Array.from({ length: 11 }, (_, i) => `a${i}@b.co`);
    expect(createInviteSchema.safeParse({ channel: "email", recipients: many }).success).toBe(false);
  });
  it("accepts link invites with no recipient", () => {
    expect(createInviteSchema.safeParse({ channel: "link" }).success).toBe(true);
    expect(createInviteSchema.safeParse({ channel: "link", eventId: crypto.randomUUID() }).success).toBe(true);
  });
});
