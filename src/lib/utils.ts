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