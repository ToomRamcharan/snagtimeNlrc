import { describe, expect, it } from "vitest";
import type { Booking, EventType } from "./demo-data";
import {
  bookingsToCsv,
  buildCalendarCells,
  buildWeeklyActivity,
  computeBookingInsights,
  dateKeyInTimeZone,
  exportTimestamp,
  filterBookingsByDateRange,
  formatMoney,
  todayKeyInTimeZone,
  validateDateRange,
} from "./booking-insights";

function booking(overrides: Partial<Booking>): Booking {
  return {
    id: "bk_1",
    eventTypeId: "et_1",
    invitee: "Ada Lovelace",
    email: "ada@example.com",
    eventTitle: "Strategy call",
    startsAt: "2026-08-25T15:00:00.000Z",
    dateLabel: "Aug 25",
    timeLabel: "10:00 AM – 10:30 AM",
    duration: 30,
    timezone: "America/Chicago",
    organizerTimeZone: "America/Chicago",
    status: "confirmed",
    hostName: "Grace Hopper",
    notificationStatus: "LOCAL_NO_EMAIL",
    answers: [],
    ...overrides,
  };
}

function eventType(overrides: Partial<EventType>): EventType {
  return {
    id: "et_1",
    title: "Strategy call",
    slug: "strategy-call",
    description: "",
    color: "#2563eb",
    status: "published",
    location: "Google Meet",
    locationType: "GOOGLE_MEET",
    locationValue: null,
    durations: [{ id: "d1", minutes: 30, label: "30 min", isDefault: true, price: 25, currency: "USD" }],
    questions: [],
    bookingWindowDays: 60,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    minimumNoticeMinutes: 120,
    bookingCount: 0,
    hostName: "Grace Hopper",
    ...overrides,
  };
}

const NOW = new Date("2026-08-26T12:00:00.000Z"); // a Wednesday

describe("dateKeyInTimeZone", () => {
  it("formats a timestamp into an organizer-local YYYY-MM-DD key", () => {
    expect(dateKeyInTimeZone("2026-08-25T02:00:00.000Z", "America/Chicago")).toBe("2026-08-24");
    expect(dateKeyInTimeZone("2026-08-25T02:00:00.000Z", "UTC")).toBe("2026-08-25");
  });

  it("returns an empty key for invalid dates", () => {
    expect(dateKeyInTimeZone("not-a-date", "UTC")).toBe("");
  });
});

describe("validateDateRange", () => {
  it("accepts empty and well-formed ranges", () => {
    expect(validateDateRange({ from: "", to: "" })).toBeNull();
    expect(validateDateRange({ from: "2026-08-01", to: "2026-08-31" })).toBeNull();
    expect(validateDateRange({ from: "2026-08-10", to: "" })).toBeNull();
  });

  it("rejects malformed and inverted ranges", () => {
    expect(validateDateRange({ from: "08/01/2026", to: "" })).toMatch(/start date is invalid/i);
    expect(validateDateRange({ from: "", to: "2026-13-01" })).toMatch(/end date is invalid/i);
    expect(validateDateRange({ from: "2026-08-31", to: "2026-08-01" })).toMatch(/after the end date/i);
  });
});

describe("filterBookingsByDateRange", () => {
  const bookings = [
    booking({ id: "a", startsAt: "2026-08-05T15:00:00.000Z" }),
    booking({ id: "b", startsAt: "2026-08-15T15:00:00.000Z" }),
    booking({ id: "c", startsAt: "2026-08-28T15:00:00.000Z" }),
  ];

  it("returns everything when no range is set", () => {
    expect(filterBookingsByDateRange(bookings, { from: "", to: "" }, "UTC")).toHaveLength(3);
  });

  it("filters inclusively on organizer-local dates", () => {
    const result = filterBookingsByDateRange(bookings, { from: "2026-08-05", to: "2026-08-15" }, "UTC");
    expect(result.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("supports open-ended ranges", () => {
    expect(filterBookingsByDateRange(bookings, { from: "2026-08-16", to: "" }, "UTC").map((item) => item.id)).toEqual(["c"]);
    expect(filterBookingsByDateRange(bookings, { from: "", to: "2026-08-05" }, "UTC").map((item) => item.id)).toEqual(["a"]);
  });
});

describe("buildWeeklyActivity", () => {
  it("buckets bookings into Monday-first weeks ending with the current week", () => {
    const bookings = [
      booking({ id: "now", startsAt: "2026-08-26T15:00:00.000Z" }),
      booking({ id: "last-week", startsAt: "2026-08-19T15:00:00.000Z" }),
      booking({ id: "canceled", status: "canceled", startsAt: "2026-08-19T16:00:00.000Z" }),
      booking({ id: "old", startsAt: "2026-06-01T15:00:00.000Z" }),
    ];
    const weeks = buildWeeklyActivity(bookings, "UTC", 8, NOW);
    expect(weeks).toHaveLength(8);
    expect(weeks.at(-1)).toMatchObject({ weekStart: "2026-08-24", confirmed: 1, canceled: 0 });
    expect(weeks.at(-2)).toMatchObject({ weekStart: "2026-08-17", confirmed: 1, canceled: 1 });
    expect(weeks.reduce((total, week) => total + week.confirmed + week.canceled, 0)).toBe(3);
  });
});

describe("computeBookingInsights", () => {
  it("aggregates counts, revenue, cancellation rate, and top events", () => {
    const events = [
      eventType({ id: "et_1", title: "Strategy call", durations: [{ id: "d1", minutes: 30, label: "30 min", isDefault: true, price: 25, currency: "USD" }] }),
      eventType({ id: "et_2", title: "Intro chat", durations: [{ id: "d2", minutes: 15, label: "15 min", isDefault: true }] }),
    ];
    const bookings = [
      booking({ id: "1", eventTypeId: "et_1", startsAt: "2026-08-25T15:00:00.000Z" }),
      booking({ id: "2", eventTypeId: "et_1", status: "confirmed", startsAt: "2026-08-25T17:00:00.000Z" }),
      booking({ id: "3", eventTypeId: "et_2", status: "pending", startsAt: "2026-08-27T15:00:00.000Z" }),
      booking({ id: "4", eventTypeId: "et_2", status: "canceled", startsAt: "2026-08-20T15:00:00.000Z" }),
    ];
    const insights = computeBookingInsights(bookings, events, "UTC", NOW);
    expect(insights.totalBookings).toBe(4);
    expect(insights.confirmedCount).toBe(2);
    expect(insights.pendingCount).toBe(1);
    expect(insights.canceledCount).toBe(1);
    expect(insights.cancellationRate).toBe(25);
    expect(insights.revenueCents).toBe(5000);
    expect(insights.pendingRevenueCents).toBe(0);
    expect(insights.currency).toBe("USD");
    expect(insights.busiestDayCount).toBe(2);
    expect(insights.topEvents[0]).toMatchObject({ title: "Strategy call", count: 2, revenueCents: 5000 });
  });

  it("handles an empty workspace without divide-by-zero errors", () => {
    const insights = computeBookingInsights([], [], "UTC", NOW);
    expect(insights.cancellationRate).toBe(0);
    expect(insights.revenueCents).toBe(0);
    expect(insights.busiestDayLabel).toBeNull();
    expect(insights.topEvents).toEqual([]);
  });
});

describe("buildCalendarCells", () => {
  it("builds a 42-cell Monday-first grid with booking counts and today marker", () => {
    const bookings = [
      booking({ id: "1", startsAt: "2026-08-26T15:00:00.000Z" }),
      booking({ id: "2", startsAt: "2026-08-26T18:00:00.000Z" }),
      booking({ id: "3", status: "canceled", startsAt: "2026-08-26T20:00:00.000Z" }),
    ];
    const cells = buildCalendarCells(2026, 8, bookings, "UTC", NOW);
    expect(cells).toHaveLength(42);
    expect(cells[0]).toMatchObject({ key: "2026-07-27", inMonth: false });
    expect(cells.find((cell) => cell.key === "2026-08-01")).toMatchObject({ inMonth: true, day: 1 });
    const today = cells.find((cell) => cell.key === "2026-08-26");
    expect(today).toMatchObject({ count: 2, isToday: true, inMonth: true });
    expect(cells.filter((cell) => cell.isToday)).toHaveLength(1);
  });
});

describe("bookingsToCsv", () => {
  it("emits a header row and escaped data rows", () => {
    const csv = bookingsToCsv([
      booking({ id: "bk_1", invitee: "Ada, Lovelace", notes: "He said \"hi\"\ntwice", cancellationReason: undefined }),
      booking({ id: "bk_2", status: "canceled", cancellationReason: "No longer needed" }),
    ], "America/Chicago");
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("Booking ID,Invitee,Invitee Email,Event,Status,Date");
    expect(lines[1]).toContain('"Ada, Lovelace"');
    expect(lines[1]).toContain('"He said ""hi""\ntwice"');
    expect(lines[2]).toContain("canceled");
    expect(lines[2]).toContain("No longer needed");
  });
});

describe("formatMoney and exportTimestamp", () => {
  it("formats whole-dollar amounts without cents", () => {
    expect(formatMoney(5000, "USD")).toBe("$50");
    expect(formatMoney(5025, "USD")).toBe("$50.25");
  });

  it("falls back gracefully for unknown currencies", () => {
    expect(formatMoney(1000, "NOT_A_CCY")).toBe("$10.00");
  });

  it("produces a compact organizer-local timestamp", () => {
    expect(exportTimestamp("UTC", NOW)).toBe("20260826");
    expect(todayKeyInTimeZone("UTC", NOW)).toBe("2026-08-26");
  });
});
