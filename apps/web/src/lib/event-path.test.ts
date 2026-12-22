import { describe, expect, it } from "vitest";
import { eventIdFromPath, eventPath } from "./event-path";

describe("eventIdFromPath", () => {
  const id = "b12079cf-34ad-42e8-9535-2ca9af2bf7cc";
  it("reads back an event's address", () => {
    expect(eventIdFromPath(eventPath(id))).toBe(id);
    expect(eventIdFromPath(`${eventPath(id)}/`)).toBe(id);
  });
  it("ignores other pages and malformed ids", () => {
    for (const p of ["/", "/invite", "/events", "/events/abc", `/events/${id}/more`]) expect(eventIdFromPath(p)).toBeNull();
  });
});
