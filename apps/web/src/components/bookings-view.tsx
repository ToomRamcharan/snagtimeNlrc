"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Booking, BookingStatus } from "./demo-data";
import { frontendApi } from "./api-adapter";
import { bookingsToCsv, exportTimestamp, filterBookingsByDateRange, validateDateRange, type DateRange } from "./booking-insights";
import { downloadBookingCalendar } from "./download-calendar";
import { Icon } from "./icons";
import { Avatar, Badge, EmptyState, PageHeader } from "./ui";
import { useWorkspaceAccess } from "./workspace-access";

const tones: Record<BookingStatus, "success" | "warning" | "danger"> = { confirmed: "success", pending: "warning", canceled: "danger" };
const PAGE_SIZE = 10;
const STATUS_ORDER: Record<BookingStatus, number> = { confirmed: 0, pending: 1, canceled: 2 };
type SortKey = "date" | "invitee" | "event" | "status";

function notificationCopy(status: Booking["notificationStatus"]) {
  switch (status) {
    case "GOOGLE_UPDATE_ACCEPTED": return "Google Calendar accepted the latest booking update.";
    case "LOCAL_NO_EMAIL": return "Saved locally. No external email was sent.";
    case "RETRY_PENDING": return "The update will be retried automatically.";
    case "PENDING": return "Waiting to sync this booking update.";
  }
}

function answerText(value: unknown) {
  if (typeof value === "string") return value;
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (value == null) return "No answer";
  try { return JSON.stringify(value); } catch { return "Recorded answer"; }
}

export function BookingsView() {
  const { canManage } = useWorkspaceAccess();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | BookingStatus>("all");
  const [dateRange, setDateRange] = useState<DateRange>({ from: "", to: "" });
  const [selected, setSelected] = useState<Booking | null>(null);
  const [workspaceTimeZone, setWorkspaceTimeZone] = useState("UTC");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortAscending, setSortAscending] = useState(true);
  const [page, setPage] = useState(1);
  const drawerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const load = useCallback(() => { frontendApi.getAccount().then(async (account) => { const [bookingItems, eventItems] = await Promise.all([frontendApi.listBookings(account.workspace.timeZone), frontendApi.listEventTypes()]); const events = new Map(eventItems.map((event) => [event.id, event])); const resolved = bookingItems.map((booking) => { const event = events.get(booking.eventTypeId); return { ...booking, ...(event ? { eventSlug: event.slug } : {}) }; }); setWorkspaceTimeZone(account.workspace.timeZone); setBookings(resolved); const params = new URLSearchParams(window.location.search); const requested = params.get("selected"); if (requested) setSelected(resolved.find((booking) => booking.id === requested) ?? null); setDateRange({ from: params.get("from") ?? "", to: params.get("to") ?? "" }); }).catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load bookings.")).finally(() => setLoading(false)); }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!selected) return; const prior = document.body.style.overflow; document.body.style.overflow = "hidden"; window.requestAnimationFrame(() => closeRef.current?.focus()); return () => { document.body.style.overflow = prior; }; }, [selected]);
  const closeDrawer = () => { setSelected(null); const url = new URL(window.location.href); if (url.searchParams.has("selected")) { url.searchParams.delete("selected"); window.history.replaceState(null, "", `${url.pathname}${url.search}`); } window.requestAnimationFrame(() => returnFocusRef.current?.focus()); };
  const trapDrawer = (event: KeyboardEvent<HTMLElement>) => { if (event.key === "Escape") { event.preventDefault(); closeDrawer(); return; } if (event.key !== "Tab") return; const focusable = [...(drawerRef.current?.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex='-1'])") ?? [])]; const first = focusable[0]; const last = focusable.at(-1); if (!first || !last) return; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } };
  const dateError = useMemo(() => validateDateRange(dateRange), [dateRange]);
  const filtered = useMemo(() => {
    const inRange = dateError ? bookings : filterBookingsByDateRange(bookings, dateRange, workspaceTimeZone);
    return inRange.filter((booking) => (status === "all" || booking.status === status) && `${booking.invitee} ${booking.email} ${booking.eventTitle}`.toLowerCase().includes(query.toLowerCase()));
  }, [bookings, query, status, dateRange, dateError, workspaceTimeZone]);
  const sorted = useMemo(() => {
    const value = (booking: Booking): string | number => {
      switch (sortKey) {
        case "invitee": return booking.invitee.toLowerCase();
        case "event": return booking.eventTitle.toLowerCase();
        case "status": return STATUS_ORDER[booking.status];
        default: return new Date(booking.startsAt).getTime();
      }
    };
    return [...filtered].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const order = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
      return sortAscending ? order : -order;
    });
  }, [filtered, sortKey, sortAscending]);
  const filtersKey = `${query}|${status}|${dateRange.from}|${dateRange.to}|${sortKey}|${sortAscending}`;
  const [appliedFiltersKey, setAppliedFiltersKey] = useState(filtersKey);
  if (appliedFiltersKey !== filtersKey) {
    setAppliedFiltersKey(filtersKey);
    setPage(1);
  }
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paged = useMemo(() => sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE), [sorted, currentPage]);
  const toggleSort = (key: SortKey) => { if (sortKey === key) setSortAscending((current) => !current); else { setSortKey(key); setSortAscending(key !== "status"); } };
  const setRange = (patch: Partial<DateRange>) => { setNotice(""); setDateRange((current) => ({ ...current, ...patch })); };
  const clearRange = () => { setNotice(""); setDateRange({ from: "", to: "" }); };
  const exportCsv = () => {
    if (exporting || filtered.length === 0) return;
    setExporting(true);
    setNotice("");
    try {
      const csv = bookingsToCsv(filtered, workspaceTimeZone);
      const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `snagtime-bookings-${exportTimestamp(workspaceTimeZone)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${filtered.length} ${filtered.length === 1 ? "booking" : "bookings"} to CSV.`);
    } catch {
      setError("The CSV export could not be created in this browser.");
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <div className="page-stack"><PageHeader title="Bookings" /><div className="sync-note" role="status"><span className="spinner" />Loading bookings…</div></div>;
  if (error && bookings.length === 0) return <div className="page-stack"><PageHeader title="Bookings" /><section className="panel error-state" role="alert"><span><Icon name="x" /></span><h2>Bookings did not load</h2><p>{error}</p><button type="button" className="button button-primary" onClick={() => { setLoading(true); setError(""); void load(); }}>Retry</button></section></div>;

  return <div className="page-stack">
    <PageHeader title="Bookings" description={`Organizer dates and times are shown in ${workspaceTimeZone}.`} />
    {error && <div className="toast toast-error" role="alert"><span><Icon name="x" /></span>{error}</div>}
    {notice && <div className="toast" role="status"><span><Icon name="check" size={13} /></span>{notice}</div>}
    <div className="toolbar bookings-toolbar">
      <div className="search-field"><Icon name="search" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, email, or event" aria-label="Search bookings" /></div>
      <div className="date-range" role="group" aria-label="Filter by organizer date range">
        <label>From<input type="date" value={dateRange.from} max={dateRange.to || undefined} onChange={(e) => setRange({ from: e.target.value })} aria-invalid={dateError ? true : undefined} /></label>
        <label>To<input type="date" value={dateRange.to} min={dateRange.from || undefined} onChange={(e) => setRange({ to: e.target.value })} aria-invalid={dateError ? true : undefined} /></label>
        {(dateRange.from || dateRange.to) && <button type="button" className="icon-button" onClick={clearRange} aria-label="Clear date filter"><Icon name="x" /></button>}
      </div>
      <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Filter booking status"><option value="all">All server statuses</option><option value="confirmed">Confirmed</option><option value="pending">Pending payment</option><option value="canceled">Canceled</option></select>
      <button type="button" className="button button-secondary" onClick={exportCsv} disabled={exporting || filtered.length === 0}><Icon name="download" size={16} />{exporting ? "Exporting…" : "Export CSV"}</button>
    </div>
    {dateError && <p className="range-error" role="alert">{dateError}</p>}
    <section className="panel bookings-panel">
      <div className="booking-table-head">
        <button type="button" className={`sort-head ${sortKey === "invitee" ? "is-sorted" : ""}`} onClick={() => toggleSort("invitee")} aria-sort={sortKey === "invitee" ? (sortAscending ? "ascending" : "descending") : undefined}>Invitee<Icon name={sortKey === "invitee" && !sortAscending ? "chevron-down" : "trending-up"} size={12} /></button>
        <button type="button" className={`sort-head ${sortKey === "event" ? "is-sorted" : ""}`} onClick={() => toggleSort("event")} aria-sort={sortKey === "event" ? (sortAscending ? "ascending" : "descending") : undefined}>Event<Icon name={sortKey === "event" && !sortAscending ? "chevron-down" : "trending-up"} size={12} /></button>
        <button type="button" className={`sort-head ${sortKey === "date" ? "is-sorted" : ""}`} onClick={() => toggleSort("date")} aria-sort={sortKey === "date" ? (sortAscending ? "ascending" : "descending") : undefined}>Date & time<Icon name={sortKey === "date" && !sortAscending ? "chevron-down" : "trending-up"} size={12} /></button>
        <button type="button" className={`sort-head ${sortKey === "status" ? "is-sorted" : ""}`} onClick={() => toggleSort("status")} aria-sort={sortKey === "status" ? (sortAscending ? "ascending" : "descending") : undefined}>Status<Icon name={sortKey === "status" && !sortAscending ? "chevron-down" : "trending-up"} size={12} /></button>
        <span />
      </div>
      <div className="booking-table">{paged.map((booking) => <button type="button" className="booking-table-row" key={booking.id} onClick={(event) => { returnFocusRef.current = event.currentTarget; const url = new URL(window.location.href); url.searchParams.set("selected", booking.id); window.history.replaceState(null, "", `${url.pathname}${url.search}`); setSelected(booking); }} aria-haspopup="dialog"><span className="invitee-cell"><Avatar name={booking.invitee} /><span><strong>{booking.invitee}</strong><small>{booking.email}</small></span></span><span><strong>{booking.eventTitle}</strong><small>{booking.duration} min</small></span><span><strong>{booking.dateLabel}</strong><small>{booking.timeLabel}</small></span><span><Badge tone={tones[booking.status]} dot>{booking.status}</Badge></span><span><Icon name="arrow-right" /></span></button>)}</div>
      {filtered.length === 0 && <EmptyState icon="search" title="No bookings found" description="Try changing your search, status, or date filters." />}
      <footer className="table-footer">
        <span>Showing {paged.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + paged.length} of {filtered.length} filtered ({bookings.length} total){(dateRange.from || dateRange.to) && !dateError ? ` · ${dateRange.from || "…"} → ${dateRange.to || "…"}` : ""}</span>
        <div>
          {(query || status !== "all" || dateRange.from || dateRange.to) && <button type="button" onClick={() => { setQuery(""); setStatus("all"); clearRange(); }}>Clear all filters</button>}
          {pageCount > 1 && <><button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} aria-label="Previous page">Prev</button><span className="page-indicator">{currentPage} / {pageCount}</span><button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount} aria-label="Next page">Next</button></>}
        </div>
      </footer>
    </section>
    {selected && <div className="drawer-layer"><button type="button" className="drawer-scrim" onClick={closeDrawer} aria-label="Close booking details" tabIndex={-1} /><aside ref={drawerRef} className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="booking-drawer-title" onKeyDown={trapDrawer}><header><div><Badge tone={tones[selected.status]} dot>{selected.status === "pending" ? "pending payment" : selected.status}</Badge><h2 id="booking-drawer-title">{selected.eventTitle}</h2><span>{selected.id}</span></div><button ref={closeRef} type="button" className="icon-button" onClick={closeDrawer} aria-label="Close booking details"><Icon name="x" /></button></header><div className="drawer-invitee"><Avatar name={selected.invitee} size="lg" /><div><strong>{selected.invitee}</strong><span>{selected.email}</span></div></div><div className="detail-list"><div><Icon name="calendar" /><span><small>Organizer date</small><strong>{new Intl.DateTimeFormat("en-US", { timeZone: workspaceTimeZone, weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(new Date(selected.startsAt))}</strong></span></div><div><Icon name="clock" /><span><small>Organizer time</small><strong>{selected.timeLabel}</strong><em>{workspaceTimeZone}</em>{selected.timezone !== workspaceTimeZone && <em>Invitee timezone: {selected.timezone}</em>}</span></div>{selected.location && <div><Icon name="video" /><span><small>Location</small><strong>{selected.location}</strong></span></div>}<div><Icon name="video" /><span><small>Calendar sync</small><strong>{selected.notificationStatus.replaceAll("_", " ").toLowerCase()}</strong><em>{notificationCopy(selected.notificationStatus)}</em></span></div><div><Icon name="team" /><span><small>Host</small><strong>{selected.hostName}</strong></span></div></div>{selected.answers.length > 0 && <section className="drawer-answer"><h3>Custom answers</h3>{selected.answers.map((answer, index) => <p key={answer.questionId ?? `${answer.questionLabel}-${index}`}><strong>{answer.questionLabel}</strong><br />{answerText(answer.value)}</p>)}</section>}{selected.cancellationReason && <section className="drawer-answer"><h3>Cancellation reason</h3><p>{selected.cancellationReason}</p></section>}{selected.notes && <section className="drawer-answer"><h3>Invitee notes</h3><p>{selected.notes}</p></section>}{selected.status !== "canceled" && <div className="manage-row"><span>Calendar</span><button type="button" onClick={() => downloadBookingCalendar(selected)}>Add to calendar (.ics)</button></div>}{canManage && selected.status !== "canceled" && selected.eventSlug && <div className="manage-row"><span>Organizer actions</span>{selected.status === "confirmed" && <Link href={`/manage/${selected.id}/reschedule?slug=${encodeURIComponent(selected.eventSlug)}`}>Reschedule</Link>}<Link href={`/manage/${selected.id}/cancel?slug=${encodeURIComponent(selected.eventSlug)}`}>Cancel</Link></div>}</aside></div>}
  </div>;
}
