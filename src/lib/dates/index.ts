/**
 * Business time (CLAUDE.md rule 7): instants are stored as UTC timestamptz;
 * business dates are calendar dates in the venue/organization time zone
 * (default Asia/Dubai). Never use fixed offsets — always the IANA zone name.
 */

export const BUSINESS_TIME_ZONE = "Asia/Dubai";

/** Calendar date in a zone, e.g. "2026-12-01". */
export type BusinessDate = string & { readonly __brand: "BusinessDate" };

export class DateError extends Error {
  override name = "DateError";
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function assertZone(tz: string) {
  if (!isValidTimeZone(tz)) throw new DateError(`invalid time zone ${tz}`);
}

export function parseBusinessDate(value: string): BusinessDate {
  const m = DATE_RE.exec(value);
  if (!m) throw new DateError(`invalid date "${value}" (expected YYYY-MM-DD)`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new DateError(`invalid calendar date "${value}"`);
  }
  return value as BusinessDate;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const partsCache = new Map<string, Intl.DateTimeFormat>();

function zonedParts(instant: Date, tz: string): ZonedParts {
  let fmt = partsCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsCache.set(tz, fmt);
  }
  const p = Object.fromEntries(fmt.formatToParts(instant).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

/** Offset of `tz` from UTC at `instant`, in milliseconds (east positive). */
export function zoneOffsetMs(instant: Date, tz: string): number {
  assertZone(tz);
  const p = zonedParts(instant, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The business date an instant falls on in `tz`. */
export function businessDateOf(instant: Date, tz: string = BUSINESS_TIME_ZONE): BusinessDate {
  assertZone(tz);
  if (Number.isNaN(instant.getTime())) throw new DateError("invalid instant");
  const p = zonedParts(instant, tz);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}` as BusinessDate;
}

/**
 * UTC instant of local wall-clock time `hh:mm` on `date` in `tz`.
 * For wall times skipped by a DST jump, the instant after the jump is returned;
 * for repeated wall times, the first occurrence. (Asia/Dubai has no DST today.)
 */
export function zonedTimeToInstant(date: BusinessDate, hhmm: string, tz: string = BUSINESS_TIME_ZONE): Date {
  assertZone(tz);
  const d = DATE_RE.exec(parseBusinessDate(date))!;
  const t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!t) throw new DateError(`invalid time "${hhmm}" (expected HH:MM)`);
  const wall = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // Two passes resolve the offset at the target instant (handles DST zones).
  let guess = wall - zoneOffsetMs(new Date(wall), tz);
  guess = wall - zoneOffsetMs(new Date(guess), tz);
  return new Date(guess);
}

/** [start, end) instants covering a business date in `tz`. */
export function businessDayRange(date: BusinessDate, tz: string = BUSINESS_TIME_ZONE): { start: Date; end: Date } {
  return { start: zonedTimeToInstant(date, "00:00", tz), end: zonedTimeToInstant(addDays(date, 1), "00:00", tz) };
}

export function addDays(date: BusinessDate, days: number): BusinessDate {
  if (!Number.isSafeInteger(days)) throw new DateError("days must be an integer");
  const d = DATE_RE.exec(parseBusinessDate(date))!;
  const next = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]) + days));
  return next.toISOString().slice(0, 10) as BusinessDate;
}

/** The business month containing `date`, as UTC instants [start, end) (start of day 1 → start of next month's day 1). */
export function businessMonthRange(date: BusinessDate, tz: string = BUSINESS_TIME_ZONE): { start: Date; end: Date } {
  const d = DATE_RE.exec(parseBusinessDate(date))!;
  const first = `${d[1]}-${d[2]}-01` as BusinessDate;
  const next = new Date(Date.UTC(Number(d[1]), Number(d[2]), 1)).toISOString().slice(0, 10) as BusinessDate;
  return { start: businessDayRange(first, tz).start, end: businessDayRange(next, tz).start };
}

/** ISO weekday 1 (Mon) … 7 (Sun) of a business date. */
export function isoWeekday(date: BusinessDate): number {
  const d = DATE_RE.exec(parseBusinessDate(date))!;
  const dow = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]))).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function formatDateTime(
  instant: Date,
  locale: "en" | "ar" = "en",
  tz: string = BUSINESS_TIME_ZONE,
  options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" },
): string {
  assertZone(tz);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-AE", {
    ...options,
    timeZone: tz,
    numberingSystem: "latn",
  }).format(instant);
}
