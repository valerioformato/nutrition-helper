// Utility functions and helpers

/**
 * Get the ISO-8601 week string ("YYYY-WW", Monday-based weeks) for a date.
 *
 * This MUST stay in agreement with:
 * - the backend's `ValidationService::get_week_string` (chrono `iso_week()`)
 * - the weekly usage SQL views (migration
 *   `20261224000001_fix_weekly_views_iso_weeks.sql`)
 *
 * Algorithm (Thursday rule): every ISO week is identified by the Thursday of
 * its Monday–Sunday week; that Thursday's calendar year is the ISO year.
 * This correctly handles year boundaries, where e.g. 2027-01-01 (Friday)
 * belongs to ISO week 2026-W53.
 */
export function getISOWeekString(date: Date): string {
  // Normalize to UTC midnight of the local calendar date to avoid
  // timezone/DST edge effects in the day arithmetic below.
  const d = new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()),
  );
  const dayNum = d.getUTCDay() || 7; // Sunday(0) → 7; Monday=1 .. Saturday=6
  // Shift to the Thursday of this Monday–Sunday week.
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );
  return `${d.getUTCFullYear()}-${week.toString().padStart(2, "0")}`;
}

/** Current week string in "YYYY-WW" ISO-8601 format (based on local date). */
export function getCurrentWeek(): string {
  return getISOWeekString(new Date());
}

/**
 * Parse a "YYYY-WW" ISO week string into its parts.
 * @throws Error if the string is not in "YYYY-WW" format.
 */
export function parseISOWeek(weekString: string): {
  isoYear: number;
  isoWeek: number;
} {
  const match = /^(\d{4})-(\d{2})$/.exec(weekString);
  if (!match) {
    throw new Error(`invalid ISO week string: ${weekString}`);
  }
  return { isoYear: Number(match[1]), isoWeek: Number(match[2]) };
}

/**
 * Monday (local midnight) of the ISO week identified by "YYYY-WW".
 *
 * Uses the anchor that January 4th is always in ISO week 1: find that
 * week's Monday, then step forward (isoWeek - 1) weeks. Handles ISO years
 * with 53 weeks (e.g. 2026-W53 starts 2026-12-28) and weeks whose Monday
 * falls in the previous/next calendar year.
 */
export function getISOWeekStart(weekString: string): Date {
  const { isoYear, isoWeek } = parseISOWeek(weekString);
  const jan4 = new Date(isoYear, 0, 4);
  const dayNum = jan4.getDay() || 7; // Sunday→7; Monday=1 .. Saturday=6
  const week1Monday = new Date(isoYear, 0, 4);
  week1Monday.setDate(week1Monday.getDate() - (dayNum - 1));
  const start = new Date(week1Monday);
  start.setDate(start.getDate() + (isoWeek - 1) * 7);
  return start;
}

/** The seven dates (Monday–Sunday, local midnight) of an ISO week. */
export function getWeekDates(weekString: string): Date[] {
  const start = getISOWeekStart(weekString);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
}

/**
 * The "YYYY-WW" string `delta` weeks away from `weekString`
 * (negative deltas move into the past).
 */
export function shiftISOWeek(weekString: string, delta: number): string {
  const start = getISOWeekStart(weekString);
  start.setDate(start.getDate() + delta * 7);
  return getISOWeekString(start);
}

/** True if `weekString` is the current ISO week. */
export function isCurrentISOWeek(weekString: string): boolean {
  return weekString === getCurrentWeek();
}

/**
 * Human-readable date range for a week, e.g. "Dec 21 – 27, 2026".
 * Month and year are spelled out when the week spans them.
 *
 * Uses an explicit month table instead of Intl so output is identical in
 * every environment (jsdom's ICU-lite fallback formats differ).
 */
const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

export function formatISOWeekLabel(weekString: string): string {
  const dates = getWeekDates(weekString);
  const first = dates[0];
  const last = dates[6];
  const firstLabel = `${MONTHS_SHORT[first.getMonth()]} ${first.getDate()}`;
  const lastLabel = `${MONTHS_SHORT[last.getMonth()]} ${last.getDate()}`;

  if (first.getFullYear() !== last.getFullYear()) {
    return `${firstLabel}, ${first.getFullYear()} – ${lastLabel}, ${last.getFullYear()}`;
  }
  if (first.getMonth() === last.getMonth()) {
    return `${firstLabel} – ${last.getDate()}, ${last.getFullYear()}`;
  }
  return `${firstLabel} – ${lastLabel}, ${last.getFullYear()}`;
}

/** "Week 52, 2026" — the ISO week number with its ISO year. */
export function formatISOWeekNumber(weekString: string): string {
  const { isoYear, isoWeek } = parseISOWeek(weekString);
  return `Week ${isoWeek}, ${isoYear}`;
}

/**
 * Format a Date as a local "YYYY-MM-DD" string.
 *
 * NOT `toISOString().split("T")[0]` — that converts to UTC first and can
 * shift the date backwards for local-midnight dates in timezones ahead of
 * UTC (e.g. Rome in winter).
 */
export function toDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}