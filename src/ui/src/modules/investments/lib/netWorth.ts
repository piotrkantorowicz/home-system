import { minorToDecimal, toMinor } from './money';

/** A wallet whose latest balance is older than this many days is flagged as stale. */
export const STALE_DAYS = 45;

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Whether a balance dated `asOf` is stale on `today`. */
export function isStale(asOf: string, today: string): boolean {
  return daysBetween(asOf, today) > STALE_DAYS;
}

export interface HistoryPoint {
  date: string;
  total: string;
  incomplete: boolean;
  /** Net deposits by that date in PLN; `null` without contributions. */
  invested?: string | null;
}

export const HISTORY_RANGES = ['6m', '1y', 'all'] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

// "All" is the server's ten-year cap, a month short so `from` never falls outside it.
const RANGE_MONTHS: Record<HistoryRange, number> = { '6m': 6, '1y': 12, all: 119 };

/**
 * The history query's `from`: the first day of the month `range` ago. The series holds month ends,
 * so it starts at that month's end.
 */
export function rangeFrom(today: string, range: HistoryRange): string {
  const month = Number(today.slice(5, 7)) - 1 - RANGE_MONTHS[range];
  return new Date(Date.UTC(Number(today.slice(0, 4)), month, 1)).toISOString().slice(0, 10);
}

/** No balance counted on that date: the server reports a plain zero. */
function isEmpty(point: HistoryPoint): boolean {
  return !point.incomplete && !point.invested && toMinor(point.total) === 0;
}

/** The series without the months before the first balance. */
export function trimEmpty(points: readonly HistoryPoint[]): readonly HistoryPoint[] {
  const first = points.findIndex((p) => !isEmpty(p));
  return first < 0 ? [] : points.slice(first);
}

export interface RangeChange {
  /** API decimal string, signed. */
  amount: string;
  /** Percent of the value at the start of the range; `null` when that was zero. */
  percent: number | null;
}

/**
 * The change from the start of the range to `total`, or `null` when there is no earlier value there:
 * the range starts before the first balance (except "all", which starts at it) or the first point is
 * incomplete (a partial baseline would mislead).
 */
export function changeOverRange(
  points: readonly HistoryPoint[],
  range: HistoryRange,
  asOf: string,
  total: string,
): RangeChange | null {
  const baseline = range === 'all' ? trimEmpty(points)[0] : points[0];
  if (!baseline || baseline.date >= asOf || baseline.incomplete || isEmpty(baseline)) return null;
  const base = toMinor(baseline.total);
  const delta = toMinor(total) - base;
  return {
    amount: minorToDecimal(delta),
    percent: base === 0 ? null : Math.round((delta / base) * 1000) / 10,
  };
}

/** Gain as a percent of `invested`, one decimal; `null` when nothing (or less) was put in. */
export function gainPercent(gain: string, invested: string): number | null {
  const base = toMinor(invested);
  return base <= 0 ? null : Math.round((toMinor(gain) / base) * 1000) / 10;
}

/** Percent change between two balances, one decimal; `null` without a previous one above zero. */
export function balanceChangePercent(
  latest: string | null,
  previous: string | null,
): number | null {
  if (latest === null || previous === null) return null;
  return gainPercent(minorToDecimal(toMinor(latest) - toMinor(previous)), previous);
}
