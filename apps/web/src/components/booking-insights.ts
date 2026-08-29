import type { Booking, EventType } from "./demo-data";

const DAY_MS = 86_400_000;

export type DateRange = { from: string; to: string };

export type ActivityPoint = { weekStart: string; label: string; confirmed: number; canceled: number };

export type BookingInsights = {
  totalBookings: number;
  confirmedCount: number;
  pendingCount: number;
  canceledCount: number;
  cancellationRate: number;
  revenueCents: number;
  pendingRevenueCents: number;
  currency: string;
  busiestDayLabel: string | null;
  busiestDayCount: number;
  averagePerWeek: number;
  topEvents: Array<{ title: string; count: number; revenueCents: number }>;
};

function pad(value: number) {
  return value.toString().padStart(2, "0");
}

/** Stable YYYY-MM-DD key for a timestamp in the organizer time zone. */
export function dateKeyInTimeZone(value: Date | string, timeZone: string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const lookup = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
    return `${lookup("year")}-${lookup("month")}-${lookup("day")}`;
  } catch {
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }
}

export function todayKeyInTimeZone(timeZone: string, now = new Date()): string {
  return dateKeyInTimeZone(now, timeZone);
}

export function parseDateKey(key: string): { year: number; month: number; day: number } | null {
  const match = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const parsed = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  if (parsed.month < 1 || parsed.month > 12 || parsed.day < 1) return null;
  if (new Date(Date.UTC(parsed.year, parsed.month, 0)).getUTCDate() < parsed.day) return null;
  return parsed;
}

/** Validate a typed/pasted date filter. Returns an error message or null. */
export function validateDateRange(range: DateRange): string | null {
  if (!range.from && !range.to) return null;
  if (range.from && !parseDateKey(range.from)) return "The start date is invalid.";
  if (range.to && !parseDateKey(range.to)) return "The end date is invalid.";
  if (range.from && range.to && range.from > range.to) return "The start date is after the end date.";
  return null;
}

/** Keep bookings whose organizer-local start date falls inside the range. */
export function filterBookingsByDateRange<T extends { startsAt: string }>(bookings: T[], range: DateRange, timeZone: string): T[] {
  if (!range.from && !range.to) return bookings;
  return bookings.filter((booking) => {
    const key = dateKeyInTimeZone(booking.startsAt, timeZone);
    if (!key) return false;
    if (range.from && key < range.from) return false;
    if (range.to && key > range.to) return false;
    return true;
  });
}

function mondayOfWeek(timeZone: string, now: Date): { year: number; month: number; day: number } {
  const parts = parseDateKey(dateKeyInTimeZone(now, timeZone)) ?? { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() };
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  const offset = (weekday + 6) % 7;
  const monday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - offset));
  return { year: monday.getUTCFullYear(), month: monday.getUTCMonth() + 1, day: monday.getUTCDate() };
}

function addDays(day: { year: number; month: number; day: number }, days: number) {
  const next = new Date(Date.UTC(day.year, day.month - 1, day.day + days));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

function keyOf(day: { year: number; month: number; day: number }) {
  return `${day.year}-${pad(day.month)}-${pad(day.day)}`;
}

/** Bucket bookings into the last N weeks (Mon–Sun) for the activity chart. */
export function buildWeeklyActivity(bookings: Booking[], timeZone: string, weekCount = 8, now = new Date()): ActivityPoint[] {
  const firstMonday = addDays(mondayOfWeek(timeZone, now), -7 * (weekCount - 1));
  const weeks: ActivityPoint[] = [];
  for (let index = 0; index < weekCount; index += 1) {
    const monday = addDays(firstMonday, 7 * index);
    weeks.push({
      weekStart: keyOf(monday),
      label: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(monday.year, monday.month - 1, monday.day))),
      confirmed: 0,
      canceled: 0,
    });
  }
  const weekKeys = new Map(weeks.map((week, index) => [week.weekStart, index]));
  for (const booking of bookings) {
    const key = dateKeyInTimeZone(booking.startsAt, timeZone);
    if (!key) continue;
    const parts = parseDateKey(key);
    if (!parts) continue;
    const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
    const mondayKey = keyOf(addDays(parts, -((weekday + 6) % 7)));
    const index = weekKeys.get(mondayKey);
    if (index === undefined) continue;
    const week = weeks[index]!;
    if (booking.status === "canceled") week.canceled += 1;
    else week.confirmed += 1;
  }
  return weeks;
}

/** Aggregate headline insights for the dashboard. */
export function computeBookingInsights(bookings: Booking[], events: EventType[], timeZone: string, now = new Date()): BookingInsights {
  const confirmed = bookings.filter((booking) => booking.status === "confirmed");
  const pending = bookings.filter((booking) => booking.status === "pending");
  const canceled = bookings.filter((booking) => booking.status === "canceled");
  const pricedEvents = events.filter((event) => event.durations.some((duration) => (duration.price ?? 0) > 0));
  const currency = pricedEvents[0]?.durations.find((duration) => duration.currency)?.currency ?? "USD";

  const defaultPriceByEvent = new Map(events.map((event) => {
    const duration = event.durations.find((item) => item.isDefault) ?? event.durations[0];
    return [event.id, Math.round((duration?.price ?? 0) * 100)];
  }));
  const revenueFor = (booking: Booking) => defaultPriceByEvent.get(booking.eventTypeId) ?? 0;

  const countsByDay = new Map<string, number>();
  for (const booking of confirmed.concat(pending)) {
    const key = dateKeyInTimeZone(booking.startsAt, timeZone);
    if (!key) continue;
    countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
  }
  let busiestDayLabel: string | null = null;
  let busiestDayCount = 0;
  for (const [key, count] of countsByDay) {
    if (count <= busiestDayCount) continue;
    const parts = parseDateKey(key);
    if (!parts) continue;
    busiestDayCount = count;
    busiestDayLabel = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
  }

  const start = mondayOfWeek(timeZone, now);
  const spanStart = Date.UTC(start.year, start.month - 1, start.day - 7 * 7);
  const recent = confirmed.concat(pending).filter((booking) => {
    const parts = parseDateKey(dateKeyInTimeZone(booking.startsAt, timeZone));
    return parts ? Date.UTC(parts.year, parts.month - 1, parts.day) >= spanStart : false;
  });

  const topEvents = [...events]
    .map((event) => {
      const eventBookings = bookings.filter((booking) => booking.eventTypeId === event.id && booking.status !== "canceled");
      return { title: event.title, count: eventBookings.length, revenueCents: eventBookings.filter((booking) => booking.status === "confirmed").reduce((total) => total + (defaultPriceByEvent.get(event.id) ?? 0), 0) };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count || b.revenueCents - a.revenueCents)
    .slice(0, 3);

  return {
    totalBookings: bookings.length,
    confirmedCount: confirmed.length,
    pendingCount: pending.length,
    canceledCount: canceled.length,
    cancellationRate: bookings.length > 0 ? Math.round((canceled.length / bookings.length) * 100) : 0,
    revenueCents: confirmed.reduce((total, booking) => total + revenueFor(booking), 0),
    pendingRevenueCents: pending.reduce((total, booking) => total + revenueFor(booking), 0),
    currency: currency.toUpperCase(),
    busiestDayLabel,
    busiestDayCount,
    averagePerWeek: Math.round((recent.length / 8) * 10) / 10,
    topEvents,
  };
}

export function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(2)}`;
  }
}

export type CalendarCell = { key: string; day: number; inMonth: boolean; count: number; isToday: boolean };

/** Build a 6-row month grid (Mon-first) with per-day booking counts. */
export function buildCalendarCells(year: number, month: number, bookings: Booking[], timeZone: string, now = new Date()): CalendarCell[] {
  const counts = new Map<string, number>();
  for (const booking of bookings) {
    if (booking.status === "canceled") continue;
    const key = dateKeyInTimeZone(booking.startsAt, timeZone);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const today = todayKeyInTimeZone(timeZone, now);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const leading = (first.getUTCDay() + 6) % 7;
  const cells: CalendarCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(Date.UTC(year, month - 1, 1 - leading + index));
    const key = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
    cells.push({ key, day: date.getUTCDate(), inMonth: date.getUTCMonth() === month - 1, count: counts.get(key) ?? 0, isToday: key === today });
  }
  return cells;
}

function csvCell(value: string | number | undefined) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Serialize bookings to a spreadsheet-friendly CSV export. */
export function bookingsToCsv(bookings: Booking[], timeZone: string): string {
  const header = ["Booking ID", "Invitee", "Invitee Email", "Event", "Status", "Date", "Start", "End", "Duration (min)", "Invitee Time Zone", "Host", "Location", "Calendar Sync", "Cancellation Reason", "Notes"];
  const rows = bookings.map((booking) => {
    const start = new Date(booking.startsAt);
    const end = new Date(start.getTime() + booking.duration * 60_000);
    const time = (value: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone, ...options }).format(value);
    return [
      booking.id,
      booking.invitee,
      booking.email,
      booking.eventTitle,
      booking.status,
      time(start, { year: "numeric", month: "2-digit", day: "2-digit" }),
      time(start, { hour: "2-digit", minute: "2-digit", hour12: false }),
      time(end, { hour: "2-digit", minute: "2-digit", hour12: false }),
      booking.duration,
      booking.timezone,
      booking.hostName,
      booking.location ?? "",
      booking.notificationStatus,
      booking.cancellationReason ?? "",
      booking.notes ?? "",
    ].map(csvCell).join(",");
  });
  return [header.join(","), ...rows].join("\r\n");
}

/** Stable organizer-local timestamp used for export filenames. */
export function exportTimestamp(timeZone: string, now = new Date()): string {
  const key = dateKeyInTimeZone(now, timeZone) || now.toISOString().slice(0, 10);
  return key.replaceAll("-", "");
}

export const MILLISECONDS_PER_DAY = DAY_MS;
