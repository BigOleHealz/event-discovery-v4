import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rememberRsvp, takePendingRsvp } from "./pending-rsvp";

describe("pending RSVP", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => items.set(k, v),
      removeItem: (k: string) => items.delete(k),
    });
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is returned once, for the event it was made on", () => {
    rememberRsvp("a", "going");
    expect(takePendingRsvp("a")).toBe("going");
    expect(takePendingRsvp("a")).toBeNull();
  });
  it("is dropped when another event is opened", () => {
    rememberRsvp("a", "going");
    expect(takePendingRsvp("b")).toBeNull();
    expect(takePendingRsvp("a")).toBeNull();
  });
  it("expires", () => {
    rememberRsvp("a", "interested");
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect(takePendingRsvp("a")).toBeNull();
  });
  it("does nothing when storage is blocked", () => {
    vi.stubGlobal("sessionStorage", undefined);
    rememberRsvp("a", "going");
    expect(takePendingRsvp("a")).toBeNull();
  });
});
