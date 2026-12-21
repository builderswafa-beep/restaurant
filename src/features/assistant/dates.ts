import { startOfDayUtc } from "@/lib/time";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Adds whole days to a YYYY-MM-DD calendar date (no time zone involved). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

export function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

export type DateRange = { start: string; end: string; days: number };

/**
 * Resolves an inclusive [start, end] range of business dates. Missing ends
 * default to `today`. Returns an error message the model can read instead of
 * throwing, so a bad range never produces a made-up answer.
 */
export function resolveRange(
  today: string,
  start: string | undefined,
  end: string | undefined,
  maxDays: number,
): DateRange | { error: string } {
  const s = start ?? end ?? today;
  const e = end ?? start ?? today;
  if (!isCalendarDate(s) || !isCalendarDate(e)) return { error: "Dates must be real calendar dates in YYYY-MM-DD format." };
  if (s > e) return { error: "start_date must be on or before end_date." };
  const days = daysBetween(s, e) + 1;
  if (days > maxDays) return { error: `That range is ${days} days; the most this tool covers at once is ${maxDays} days.` };
  return { start: s, end: e, days };
}

/** [start, end) UTC instants covering the local business dates of a range. */
export function rangeInstants(timeZone: string, range: DateRange): { from: string; to: string } {
  return {
    from: startOfDayUtc(timeZone, range.start).toISOString(),
    to: startOfDayUtc(timeZone, addDays(range.end, 1)).toISOString(),
  };
}

/** "21 Dec, 7:30 pm" in the branch's time zone. */
export function formatLocalTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}
