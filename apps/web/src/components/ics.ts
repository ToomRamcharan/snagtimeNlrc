/** Minimal RFC 5545 (iCalendar) VCALENDAR/VEVENT generation for "Add to calendar" downloads. */

export type CalendarEventInput = {
  id: string;
  title: string;
  startAt: string;
  /** ISO timestamp; falls back to startAt + durationMinutes when omitted. */
  endAt?: string;
  durationMinutes?: number;
  location?: string;
  description?: string;
  /** Public or manage URL invitees can reopen from their calendar. */
  url?: string;
  organizerName?: string;
  inviteeEmail?: string;
  /** Optional supply for deterministic output (defaults to the current time). */
  generatedAt?: Date;
};

const PRODUCT_ID = "-//SnagTime//Booking//EN";
const UID_DOMAIN = "snagtime.local";

function utcStamp(value: Date): string {
  return [
    value.getUTCFullYear(),
    String(value.getUTCMonth() + 1).padStart(2, "0"),
    String(value.getUTCDate()).padStart(2, "0"),
    "T",
    String(value.getUTCHours()).padStart(2, "0"),
    String(value.getUTCMinutes()).padStart(2, "0"),
    String(value.getUTCSeconds()).padStart(2, "0"),
    "Z",
  ].join("");
}

function escapeText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\n");
}

/** Fold a content line to 75 octets per RFC 5545 §3.1 (continuation lines start with a space). */
function foldLine(line: string): string {
  const LIMIT = 75;
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= LIMIT) return line;
  const chunks: string[] = [];
  let current = "";
  let size = 0;
  let budget = LIMIT;
  for (const char of line) {
    const width = encoder.encode(char).length;
    if (size + width > budget) {
      chunks.push(current);
      current = " ";
      size = 1; // the leading space counts toward the continuation line budget
      budget = LIMIT;
    }
    current += char;
    size += width;
  }
  chunks.push(current);
  return chunks.join("\r\n");
}

function line(name: string, value: string): string {
  return foldLine(`${name}:${value}`);
}

export function buildIcsEvent(input: CalendarEventInput): string {
  const start = new Date(input.startAt);
  if (Number.isNaN(start.getTime())) throw new Error("The booking start time is invalid.");
  const end = input.endAt ? new Date(input.endAt) : new Date(start.getTime() + (input.durationMinutes ?? 30) * 60_000);
  if (Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) throw new Error("The booking end time is invalid.");
  const generatedAt = input.generatedAt ?? new Date();
  const descriptionParts = [
    input.description?.trim() || `Booked with ${input.organizerName ?? "the host"} via SnagTime.`,
    input.url ? `Manage this booking: ${input.url}` : "",
    input.inviteeEmail ? `Invitee: ${input.inviteeEmail}` : "",
  ].filter(Boolean);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    line("PRODID", PRODUCT_ID),
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    line("UID", `${input.id}@${UID_DOMAIN}`),
    line("DTSTAMP", utcStamp(generatedAt)),
    line("DTSTART", utcStamp(start)),
    line("DTEND", utcStamp(end)),
    line("SUMMARY", escapeText(input.title || "SnagTime booking")),
    ...(input.location ? [line("LOCATION", escapeText(input.location))] : []),
    line("DESCRIPTION", escapeText(descriptionParts.join("\n\n"))),
    ...(input.url ? [line("URL", input.url)] : []),
    ...(input.organizerName ? [line("ORGANIZER;CN=" + escapeText(input.organizerName), `mailto:noreply@${UID_DOMAIN}`)] : []),
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.join("\r\n")}\r\n`;
}

/** Filesystem-safe download name derived from the event title and start date. */
export function icsFileName(input: Pick<CalendarEventInput, "title" | "startAt">): string {
  const start = new Date(input.startAt);
  const datePart = Number.isNaN(start.getTime()) ? "event" : start.toISOString().slice(0, 10);
  const slug = input.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "booking";
  return `${slug}-${datePart}.ics`;
}
