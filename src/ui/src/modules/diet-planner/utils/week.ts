import { iso } from './weekHistory';

export interface DateRange {
  from: string;
  to: string;
}

type WeekStart = 'monday' | 'sunday';

/** Midnight of the first day of the week that `date` is in. */
export function getWeekStart(date: Date, weekStart: WeekStart) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const day = d.getDay();
  const diff =
    weekStart === 'sunday' ? d.getDate() - day : d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return d;
}

/** How many days of the week plan fit on a phone or a tablet. */
export const SHORT_WEEK_DAYS = 3;

/**
 * The days of a week shown at once on a small screen, and where its arrows lead. All values count from
 * the first day of the week; `day` is the selected one, 0 to 6.
 */
export function shortWeek(day: number) {
  // The last days share one window, so that it is always full.
  const last = 7 - SHORT_WEEK_DAYS;
  const start = Math.min(day, last);
  return {
    start,
    // Both lead to the first day of the window they open, which is then the selected one.
    // Into the week before only from its first day, or a step could jump over the days in between.
    previous: start === 0 ? -SHORT_WEEK_DAYS : Math.max(0, start - SHORT_WEEK_DAYS),
    next: start === last ? 7 : Math.min(start + SHORT_WEEK_DAYS, last),
  };
}

/** Seven days, the first one `offset` days after `date`. */
export function sevenDays(date: Date, offset = 0): DateRange {
  const day = (n: number) =>
    iso(new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset + n));
  return { from: day(0), to: day(6) };
}

/** The ranges offered on the shopping list, and the one it opens on. */
export function shoppingRanges(today: Date, weekStart: WeekStart) {
  const start = getWeekStart(today, weekStart);
  const thisWeek = sevenDays(start);
  const nextWeek = sevenDays(start, 7);
  return {
    next7Days: sevenDays(today),
    thisWeek,
    nextWeek,
    // Ticks belong to an exact range, so the default moves once a week, not every day.
    initial: thisWeek.to === iso(today) ? nextWeek : thisWeek,
  };
}
