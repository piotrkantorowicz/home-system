function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The user's local calendar day as `YYYY-MM-DD` — never via UTC, so late evenings stay on the same day. */
export function todayLocal(now: Date = new Date()): string {
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** `iso` shifted by whole calendar days, using date parts only (no time zone involved). */
export function shiftDays(iso: string, days: number): string {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && shiftDays(value, 0) === value;
}

export function currentMonth(now: Date = new Date()): string {
  return todayLocal(now).slice(0, 7);
}

/** The lowest month the API accepts. */
export const FIRST_MONTH = '2000-01';

/** `YYYY-MM` moved by whole months; year ends and leap years need no special casing with date parts. */
export function shiftMonth(month: string, delta: number): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, number - 1 + delta, 1));
  return shifted.toISOString().slice(0, 7);
}

export function isMonth(value: string): boolean {
  return /^\d{4}-\d{2}$/.test(value) && shiftMonth(value, 0) === value;
}

/** "October 2026" / "październik 2026" for a `YYYY-MM` month. */
export function formatMonth(month: string, lang: string): string {
  return new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
}

/** Last calendar day of a `YYYY-MM` month as `YYYY-MM-DD`. */
export function monthEnd(month: string): string {
  return shiftDays(`${shiftMonth(month, 1)}-01`, -1);
}

/** Whole days after today until the month ends; `null` for any month but the current one. */
export function daysLeft(month: string, now: Date = new Date()): number | null {
  const today = todayLocal(now);
  if (!today.startsWith(month)) return null;
  return Number(monthEnd(month).slice(8)) - Number(today.slice(8));
}
