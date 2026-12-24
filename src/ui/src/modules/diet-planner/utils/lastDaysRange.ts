import { iso } from './weekHistory';

/** The local days from `days` before `today` up to `today`, both as `YYYY-MM-DD`. */
export function lastDaysRange(
  days: number,
  today: Date = new Date(),
): { from: string; to: string } {
  // Built from date parts: the same time of day does not exist on every day in every zone.
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
  return { from: iso(from), to: iso(today) };
}
