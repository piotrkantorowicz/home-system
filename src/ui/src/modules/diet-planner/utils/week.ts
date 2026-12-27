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
