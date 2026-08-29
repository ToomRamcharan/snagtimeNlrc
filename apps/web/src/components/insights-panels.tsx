"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Booking, EventType } from "./demo-data";
import {
  buildCalendarCells,
  buildWeeklyActivity,
  computeBookingInsights,
  formatMoney,
} from "./booking-insights";
import { Icon } from "./icons";
import { EmptyState, SectionHeader } from "./ui";

/** Stacked weekly bar chart of confirmed/pending vs canceled bookings. */
export function ActivityChart({ bookings, timeZone, now }: { bookings: Booking[]; timeZone: string; now: Date }) {
  const weeks = useMemo(() => buildWeeklyActivity(bookings, timeZone, 8, now), [bookings, timeZone, now]);
  const max = Math.max(1, ...weeks.map((week) => week.confirmed + week.canceled));
  const total = weeks.reduce((sum, week) => sum + week.confirmed + week.canceled, 0);
  return (
    <section className="panel insights-panel activity-panel">
      <SectionHeader
        title="Booking activity"
        description={`${total} ${total === 1 ? "booking" : "bookings"} over the last 8 weeks`}
        action={<span className="chart-legend"><i className="legend-swatch legend-confirmed" />Scheduled<i className="legend-swatch legend-canceled" />Canceled</span>}
      />
      {total === 0 ? (
        <EmptyState icon="chart" title="No recent activity" description="Bookings from the last eight weeks will chart here." />
      ) : (
        <div className="activity-chart" role="img" aria-label={`Weekly bookings for the last 8 weeks: ${weeks.map((week) => `${week.label} ${week.confirmed} scheduled, ${week.canceled} canceled`).join("; ")}`}>
          {weeks.map((week) => {
            const scheduled = (week.confirmed / max) * 100;
            const canceled = (week.canceled / max) * 100;
            return (
              <div className="activity-column" key={week.weekStart}>
                <span className="activity-count">{week.confirmed + week.canceled > 0 ? week.confirmed + week.canceled : ""}</span>
                <div className="activity-bars">
                  {week.canceled > 0 && <span className="activity-bar activity-bar-canceled" style={{ height: `${canceled}%` }} />}
                  {week.confirmed > 0 && <span className="activity-bar activity-bar-confirmed" style={{ height: `${scheduled}%` }} />}
                </div>
                <span className="activity-label">{week.label}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Headline insights: revenue, busiest day, weekly average, top event types. */
export function InsightsPanel({ bookings, events, timeZone, now }: { bookings: Booking[]; events: EventType[]; timeZone: string; now: Date }) {
  const insights = useMemo(() => computeBookingInsights(bookings, events, timeZone, now), [bookings, events, timeZone, now]);
  const rows: Array<{ icon: "sparkles" | "calendar" | "clock"; label: string; value: string; detail: string }> = [
    {
      icon: "sparkles",
      label: "Confirmed revenue",
      value: formatMoney(insights.revenueCents, insights.currency),
      detail: insights.pendingRevenueCents > 0 ? `${formatMoney(insights.pendingRevenueCents, insights.currency)} awaiting payment` : "From priced confirmed bookings",
    },
    {
      icon: "calendar",
      label: "Busiest day",
      value: insights.busiestDayLabel ?? "No bookings yet",
      detail: insights.busiestDayCount > 0 ? `${insights.busiestDayCount} ${insights.busiestDayCount === 1 ? "meeting" : "meetings"} scheduled` : "Book meetings to see peaks",
    },
    {
      icon: "clock",
      label: "Weekly average",
      value: `${insights.averagePerWeek}`,
      detail: "Meetings per week, last 8 weeks",
    },
  ];
  return (
    <section className="panel insights-panel">
      <SectionHeader title="Insights" description="Trends across this workspace" />
      <div className="insight-list">
        {rows.map((row) => (
          <div className="insight-row" key={row.label}>
            <span className="insight-icon"><Icon name={row.icon} size={16} /></span>
            <div><small>{row.label}</small><strong>{row.value}</strong><em>{row.detail}</em></div>
          </div>
        ))}
      </div>
      {insights.topEvents.length > 0 && (
        <div className="top-events">
          <h3>Top event types</h3>
          {insights.topEvents.map((event, index) => {
            const share = insights.topEvents[0] ? event.count / insights.topEvents[0].count : 0;
            return (
              <div className="top-event-row" key={event.title}>
                <span className="top-event-rank">{index + 1}</span>
                <div className="top-event-main">
                  <div><strong>{event.title}</strong><span>{event.count} {event.count === 1 ? "booking" : "bookings"}{event.revenueCents > 0 ? ` · ${formatMoney(event.revenueCents, insights.currency)}` : ""}</span></div>
                  <div className="top-event-track"><span style={{ width: `${Math.max(share * 100, 6)}%` }} /></div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Navigable month calendar with per-day booking dots; clicking a day opens the filtered bookings list. */
export function MiniCalendar({ bookings, timeZone, now }: { bookings: Booking[]; timeZone: string; now: Date }) {
  const initial = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(now);
    return { year: Number(parts.find((part) => part.type === "year")?.value), month: Number(parts.find((part) => part.type === "month")?.value) };
  }, [timeZone, now]);
  const [view, setView] = useState(initial);
  const cells = useMemo(() => buildCalendarCells(view.year, view.month, bookings, timeZone, now), [view, bookings, timeZone, now]);
  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(view.year, view.month - 1, 1)));
  const shift = (delta: number) => setView((current) => {
    const next = new Date(Date.UTC(current.year, current.month - 1 + delta, 1));
    return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1 };
  });
  const monthTotal = cells.reduce((total, cell) => (cell.inMonth ? total + cell.count : total), 0);
  return (
    <section className="panel insights-panel mini-calendar-panel">
      <SectionHeader
        title="Calendar"
        description={`${monthTotal} ${monthTotal === 1 ? "booking" : "bookings"} in ${monthLabel}`}
        action={<div className="calendar-nav">
          <button type="button" className="icon-button" onClick={() => shift(-1)} aria-label="Previous month"><Icon name="chevron-left" /></button>
          <button type="button" className="icon-button" onClick={() => shift(1)} aria-label="Next month"><Icon name="chevron-right" /></button>
        </div>}
      />
      <div className="mini-calendar" aria-label={`Bookings for ${monthLabel}`}>
        {WEEKDAY_LABELS.map((day) => <span className="mini-calendar-weekday" key={day}>{day}</span>)}
        {cells.map((cell) => (
          <Link
            key={cell.key}
            className={`mini-calendar-day ${cell.inMonth ? "" : "is-outside"} ${cell.isToday ? "is-today" : ""} ${cell.count > 0 ? "has-bookings" : ""}`}
            href={`/bookings?from=${cell.key}&to=${cell.key}`}
            aria-label={`${cell.count} ${cell.count === 1 ? "booking" : "bookings"} on ${cell.key}${cell.isToday ? " (today)" : ""}`}
          >
            <span>{cell.day}</span>
            {cell.count > 0 && <i>{cell.count > 3 ? cell.count : "•".repeat(cell.count)}</i>}
          </Link>
        ))}
      </div>
      <p className="aside-note"><span className="legend-dot" />Select a day to review its bookings.</p>
    </section>
  );
}
