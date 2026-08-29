"use client";

import type { Booking } from "./demo-data";
import { buildIcsEvent, icsFileName, type CalendarEventInput } from "./ics";

function triggerDownload(fileName: string, contents: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function manageUrl(id: string, slug?: string) {
  if (typeof window === "undefined") return undefined;
  return `${window.location.origin}/manage/${encodeURIComponent(id)}/reschedule${slug ? `?slug=${encodeURIComponent(slug)}` : ""}`;
}

/** Build and download an .ics file for an organizer-dashboard booking. */
export function downloadBookingCalendar(booking: Booking) {
  const input: CalendarEventInput = {
    id: booking.id,
    title: booking.eventTitle,
    startAt: booking.startsAt,
    durationMinutes: booking.duration,
    location: booking.location,
    description: `Meeting with ${booking.invitee} (${booking.email})`,
    url: manageUrl(booking.id, booking.eventSlug),
    organizerName: booking.hostName,
    inviteeEmail: booking.email,
  };
  triggerDownload(icsFileName(input), buildIcsEvent(input), "text/calendar;charset=utf-8");
}

/** Build and download an .ics file from a confirmed public/manage booking payload. */
export function downloadSummaryCalendar(booking: {
  id: string; eventTitleSnapshot: string; startAt: string; endAt: string; durationMinutes: number;
  inviteeName: string; inviteeEmail: string; hostName: string;
}, location: string, slug: string) {
  const input: CalendarEventInput = {
    id: booking.id,
    title: booking.eventTitleSnapshot,
    startAt: booking.startAt,
    endAt: booking.endAt,
    durationMinutes: booking.durationMinutes,
    location,
    description: `Meeting with ${booking.inviteeName}`,
    url: manageUrl(booking.id, slug),
    organizerName: booking.hostName,
    inviteeEmail: booking.inviteeEmail,
  };
  triggerDownload(icsFileName(input), buildIcsEvent(input), "text/calendar;charset=utf-8");
}
