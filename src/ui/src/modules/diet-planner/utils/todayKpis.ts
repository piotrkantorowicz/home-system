import { normalizeWeight } from './normalizeWeight';
import { lastDates } from './waterHistory';

import type { DailyNutrition } from '../api/hooks/useMeals';
import type { WeightEntryDto } from '../api/hooks/useWeightEntries';

// ponytail: a fixed 08:00–22:00 drinking day; no user setting for it exists yet.
const DAY_START_HOUR = 8;
const DAY_END_HOUR = 22;

/** Protein eaten today minus yesterday; `null` when either day has nothing logged. */
export function proteinDelta(week: DailyNutrition[], today: string): number | null {
  const [yesterday] = lastDates(today, 2);
  const on = (date: string | undefined) => week.find((d) => d.date.slice(0, 10) === date);
  const current = on(today);
  const previous = on(yesterday);
  return current && previous ? current.protein - previous.protein : null;
}

export interface WeightSummary {
  latestKg: number;
  latestDate: string;
  /** Newest minus oldest entry of the last 7 days; `null` with fewer than two entries there. */
  deltaKg: number | null;
}

export function weightSummary(entries: WeightEntryDto[], today: string): WeightSummary | null {
  const past = entries
    .map((e) => ({ date: e.date.slice(0, 10), kg: normalizeWeight(e.weightKg) }))
    .filter((e) => e.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latest = past.at(-1);
  if (!latest) return null;

  // Seven days back inclusive, so "the same weekday last week" counts.
  const [from = today] = lastDates(today, 8);
  const [oldest, ...rest] = past.filter((e) => e.date >= from);
  return {
    latestKg: latest.kg,
    latestDate: latest.date,
    deltaKg: oldest && rest.length > 0 ? latest.kg - oldest.kg : null,
  };
}

/** Whether intake is under the share of the target expected by this time of day. */
export function isWaterBehind(totalMl: number, targetMl: number, now: Date): boolean {
  const hour = now.getHours() + now.getMinutes() / 60;
  const share = Math.min(1, Math.max(0, (hour - DAY_START_HOUR) / (DAY_END_HOUR - DAY_START_HOUR)));
  return totalMl < targetMl * share;
}
