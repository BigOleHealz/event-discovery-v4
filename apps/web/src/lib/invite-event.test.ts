import { describe, expect, it } from "vitest";
import { isInAppBrowser } from "./in-app-browser";
import { formatInviteWhen, formatPlace, inviteEventState, mapsHref } from "./invite-event";
import { clearIntent, saveIntent, takeIntent } from "./invite-intent";

const at = (iso: string) => new Date(iso);

describe("inviteEventState", () => {
  const show = { status: "scheduled" as const, startsAt: at("2026-12-22T20:00:00-05:00"), endsAt: null };
  it("goes by the end time when there is one", () => {
    const e = { ...show, endsAt: at("2026-12-22T23:00:00-05:00") };
    expect(inviteEventState(e, at("2026-12-22T22:59:00-05:00"))).toBe("open");
    expect(inviteEventState(e, at("2026-12-22T23:01:00-05:00"))).toBe("over");
  });
  it("keeps an event without an end open past midnight, then closes it", () => {
    expect(inviteEventState(show, at("2026-12-23T00:30:00-05:00"))).toBe("open");
    expect(inviteEventState(show, at("2026-12-23T03:00:00-05:00"))).toBe("over");
  });
  it("keeps a date-only event open all day", () => {
    const e = { ...show, startsAt: at("2026-12-22T00:00:00-05:00") };
    expect(inviteEventState(e, at("2026-12-22T23:00:00-05:00"))).toBe("open");
    expect(inviteEventState(e, at("2026-12-23T00:01:00-05:00"))).toBe("over");
  });
  it("reports cancelled, postponed and unlisted events", () => {
    expect(inviteEventState({ ...show, status: "cancelled" }, at("2026-12-01T00:00:00Z"))).toBe("cancelled");
    expect(inviteEventState({ ...show, status: "postponed" }, at("2026-12-01T00:00:00Z"))).toBe("postponed");
    expect(inviteEventState({ ...show, status: "unlisted" }, at("2026-12-01T00:00:00Z"))).toBe("unlisted");
  });
});

describe("event text", () => {
  it("shows Philadelphia time whatever the server's zone", () => {
    const start = at("2026-12-23T01:00:00Z");
    expect(formatInviteWhen(start, at("2026-12-22T15:00:00Z"))).toBe("Today, 8:00 PM");
    expect(formatInviteWhen(start, at("2026-12-20T15:00:00Z"))).toBe("Tue, Dec 22, 8:00 PM");
  });
  it("links to a map by address, or by point without one", () => {
    const e = { venueName: "LOVE Park", venueAddress: "1599 JFK Blvd", venueCity: "Philadelphia", lat: 39.95, lng: -75.16 };
    expect(formatPlace(e)).toBe("LOVE Park, 1599 JFK Blvd");
    expect(mapsHref(e)).toContain(encodeURIComponent("LOVE Park, 1599 JFK Blvd, Philadelphia"));
    expect(mapsHref({ ...e, venueAddress: null })).toContain(encodeURIComponent("39.95,-75.16"));
  });
});

describe("sign-in intent", () => {
  const store = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };
  it("works once, for the invite that was tapped", () => {
    const s = store();
    expect(takeIntent(s, "a")).toBe(false);
    saveIntent(s, "a");
    expect(takeIntent(s, "a")).toBe(true);
    expect(takeIntent(s, "a")).toBe(false);
    saveIntent(s, "a");
    expect(takeIntent(s, "b")).toBe(false);
  });
  it("expires, and can be cleared", () => {
    const s = store();
    saveIntent(s, "a", 0);
    expect(takeIntent(s, "a", 11 * 60_000)).toBe(false);
    saveIntent(s, "a");
    clearIntent(s);
    expect(takeIntent(s, "a")).toBe(false);
  });
});

describe("isInAppBrowser", () => {
  const ios = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9";
  it.each([
    [`${ios} Mobile/15E148 Instagram 350.0.0`, true],
    [`${ios} Mobile/15E148`, true],
    [`${android}; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0 Mobile Safari/537.36`, true],
    [`${ios} Version/18.1 Mobile/15E148 Safari/604.1`, false],
    [`${ios} CriOS/130.0 Mobile/15E148 Safari/604.1`, false],
    [`${android}) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36`, false],
    [null, false],
  ])("%s → %s", (ua, expected) => expect(isInAppBrowser(ua)).toBe(expected));
});
