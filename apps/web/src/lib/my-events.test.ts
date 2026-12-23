import type { RsvpEvent } from "@event-discovery/db/types";
import { describe, expect, it } from "vitest";
import { changedLabel, stillToCome } from "./my-events";

const now = new Date("2026-12-22T20:00:00Z"); // 3 PM in Philadelphia
const event = (id: string, startsAt: string, endsAt: string | null = null, status: RsvpEvent["status"] = "scheduled") =>
  ({ id, startsAt, endsAt, status }) as RsvpEvent;

describe("stillToCome", () => {
  it("keeps today's and later events, and drops the ones that are over", () => {
    const events = [
      event("last night", "2026-12-22T01:00:00Z"),
      event("ended at noon", "2026-12-22T15:00:00Z", "2026-12-22T17:00:00Z"),
      event("cancelled, and was this morning", "2026-12-22T14:00:00Z", "2026-12-22T16:00:00Z", "cancelled"),
      event("started, no end given", "2026-12-22T18:00:00Z"),
      event("still running", "2026-12-20T18:00:00Z", "2026-12-23T18:00:00Z"),
      event("cancelled tomorrow", "2026-12-23T18:00:00Z", null, "cancelled"),
    ];
    expect(stillToCome(events, now).map((e) => e.id)).toEqual(["started, no end given", "still running", "cancelled tomorrow"]);
  });
});

it("labels only events that changed", () => {
  expect(changedLabel("scheduled")).toBeNull();
  expect(changedLabel("cancelled")).toBe("Cancelled");
  expect(changedLabel("unlisted")).toMatch(/no longer listed/i);
});
