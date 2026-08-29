import { describe, expect, it } from "vitest";
import { buildIcsEvent, icsFileName } from "./ics";

const EVENT = {
  id: "bk_123",
  title: "Strategy call",
  startAt: "2026-08-25T15:00:00.000Z",
  endAt: "2026-08-25T15:30:00.000Z",
  location: "Google Meet",
  url: "https://example.com/manage/bk_123",
  organizerName: "Grace Hopper",
  inviteeEmail: "ada@example.com",
  generatedAt: new Date("2026-08-20T12:00:00.000Z"),
};

describe("buildIcsEvent", () => {
  it("produces a complete VCALENDAR with folded CRLF lines", () => {
    const ics = buildIcsEvent(EVENT);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("VERSION:2.0\r\n");
    expect(ics).toContain("BEGIN:VEVENT\r\n");
    expect(ics).toContain("UID:bk_123@snagtime.local\r\n");
    expect(ics).toContain("DTSTAMP:20260820T120000Z\r\n");
    expect(ics).toContain("DTSTART:20260825T150000Z\r\n");
    expect(ics).toContain("DTEND:20260825T153000Z\r\n");
    expect(ics).toContain("SUMMARY:Strategy call\r\n");
    expect(ics).toContain("LOCATION:Google Meet\r\n");
    expect(ics).toContain("URL:https://example.com/manage/bk_123\r\n");
    expect(ics).toContain("STATUS:CONFIRMED\r\n");
    // no bare LF — every newline must be CRLF
    expect(ics.replaceAll("\r\n", "")).not.toContain("\n");
    // no unfolded line exceeds 75 octets
    for (const physical of ics.split("\r\n")) {
      expect(new TextEncoder().encode(physical).length).toBeLessThanOrEqual(75);
    }
  });

  it("escapes commas, semicolons, backslashes, and newlines in text fields", () => {
    const ics = buildIcsEvent({ ...EVENT, title: "Q3 planning, review; north\\south", description: "line one\nline two" });
    expect(ics).toContain("SUMMARY:Q3 planning\\, review\\; north\\\\south\r\n");
    expect(ics).toContain("line one\\nline two");
  });

  it("derives DTEND from durationMinutes when endAt is omitted", () => {
    const ics = buildIcsEvent({ id: "bk_9", title: "Intro", startAt: "2026-09-01T10:00:00.000Z", durationMinutes: 45 });
    expect(ics).toContain("DTEND:20260901T104500Z\r\n");
  });

  it("rejects invalid or inverted times", () => {
    expect(() => buildIcsEvent({ id: "x", title: "Bad", startAt: "not-a-date" })).toThrow(/start time is invalid/i);
    expect(() => buildIcsEvent({ id: "x", title: "Bad", startAt: "2026-09-01T10:00:00.000Z", endAt: "2026-09-01T09:00:00.000Z" })).toThrow(/end time is invalid/i);
  });

  it("uses the current time for DTSTAMP when generatedAt is omitted", () => {
    const ics = buildIcsEvent({ id: "bk_live", title: "Live", startAt: "2026-09-01T10:00:00.000Z", endAt: "2026-09-01T10:30:00.000Z" });
    expect(ics).toMatch(/DTSTAMP:\d{8}T\d{6}Z\r\n/);
  });
});

describe("icsFileName", () => {
  it("builds a slugified file name from the title and date", () => {
    expect(icsFileName({ title: "Strategy Call!", startAt: "2026-08-25T15:00:00.000Z" })).toBe("strategy-call-2026-08-25.ics");
    expect(icsFileName({ title: "   ", startAt: "2026-08-25T15:00:00.000Z" })).toBe("booking-2026-08-25.ics");
  });
});
