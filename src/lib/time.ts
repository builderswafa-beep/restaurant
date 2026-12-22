/** Calendar date (YYYY-MM-DD) of `at` in an IANA time zone. */
export function dateInTimeZone(timeZone: string, at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Offset (ms) of a time zone from UTC at a given instant. */
function zoneOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** UTC instant of local midnight for `date` (YYYY-MM-DD) in the given zone (DST-safe). */
export function startOfDayUtc(timeZone: string, date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  const first = new Date(guess.getTime() - zoneOffsetMs(timeZone, guess));
  // Re-evaluate once in case the offset differs at the corrected instant (DST edges).
  return new Date(guess.getTime() - zoneOffsetMs(timeZone, first));
}

/** [start, end) UTC range covering the local calendar day of `at` in the zone. */
export function localDayRange(timeZone: string, at: Date = new Date()): { date: string; start: Date; end: Date } {
  const date = dateInTimeZone(timeZone, at);
  const start = startOfDayUtc(timeZone, date);
  const next = new Date(start.getTime() + 36 * 3600 * 1000); // safely inside the next day
  const end = startOfDayUtc(timeZone, dateInTimeZone(timeZone, next));
  return { date, start, end };
}

/** The last `days` calendar days in the zone, today included: first date and the instant it starts. */
export function lastDaysRange(timeZone: string, days: number, at: Date = new Date()): { from: string; start: Date } {
  const today = dateInTimeZone(timeZone, at);
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { from, start: startOfDayUtc(timeZone, from) };
}
