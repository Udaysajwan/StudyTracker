export const KOLKATA_TIMEZONE = "Asia/Kolkata";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MS_PER_DAY = 86_400_000;

const kolkataDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: KOLKATA_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function parseDateParts(
  dateStr: string,
  minYear = 1,
  maxYear = 9999,
): [number, number, number] | null {
  if (!DATE_PATTERN.test(dateStr)) {
    return null;
  }
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return [year, month, day];
}

function formatUtcDate(utcDate: Date): string {
  const year = String(utcDate.getUTCFullYear()).padStart(4, "0");
  const month = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utcDate.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getTodayInKolkata(now: Date = new Date()): string {
  return kolkataDateFormatter.format(now);
}

export function isValidDateString(value: string): boolean {
  return parseDateParts(value, MIN_YEAR, MAX_YEAR) !== null;
}

export function addDays(dateStr: string, days: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  if (!Number.isSafeInteger(days)) {
    throw new RangeError(`Invalid days offset: ${days}`);
  }
  const [year, month, day] = parts;
  return formatUtcDate(new Date(Date.UTC(year, month - 1, day + days)));
}

export function diffDays(fromDateStr: string, toDateStr: string): number {
  const fromParts = parseDateParts(fromDateStr);
  const toParts = parseDateParts(toDateStr);
  if (!fromParts || !toParts) {
    throw new RangeError(`Invalid date string(s): ${fromDateStr}, ${toDateStr}`);
  }
  const fromMs = Date.UTC(fromParts[0], fromParts[1] - 1, fromParts[2]);
  const toMs = Date.UTC(toParts[0], toParts[1] - 1, toParts[2]);
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function getMondayWeekStart(dateStr: string): string {
  const parts = parseDateParts(dateStr);
  if (!parts) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  const [year, month, day] = parts;
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const offset = (utcDay + 6) % 7;
  return addDays(dateStr, -offset);
}

export function getWeekEnd(weekStart: string): string {
  return addDays(weekStart, 6);
}

export function getMonthKey(dateStr: string): string {
  if (!parseDateParts(dateStr)) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  return dateStr.slice(0, 7);
}

export function getYearKey(dateStr: string): string {
  if (!parseDateParts(dateStr)) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  return dateStr.slice(0, 4);
}
