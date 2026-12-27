import { argumentLabel, argumentText } from './actionText';

import type { TFunction } from 'i18next';

/** A value with more records than this, nested ones included, starts folded on the card. */
const LONG_AFTER = 5;

export type Row = Record<string, unknown>;

export function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isRows(value: unknown): value is Row[] {
  return Array.isArray(value) && value.length > 0 && value.every(isRecord);
}

/** Records in lists, at any depth. An object that is a single field is not one itself. */
function countRecords(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 0;
  const children: unknown[] = Object.values(value);
  const own = Array.isArray(value) ? children.filter(isRecord).length : 0;
  return children.reduce<number>((sum, child) => sum + countRecords(child), own);
}

export function isLong(value: unknown): boolean {
  return countRecords(value) > LONG_AFTER;
}

/** A plan's schedule says more as its dates and meals than as a number of days. */
function scheduleLines(t: TFunction, lang: string, days: Row[]): string[] {
  const dates = days
    .map((day) => day.date)
    .filter((date) => typeof date === 'string')
    .sort();
  const [first, last] = [dates.at(0), dates.at(-1)].map(
    (date) => date && argumentText(t, lang, 'date', date),
  );
  const meals = days.reduce(
    (sum, day) => sum + (Array.isArray(day.meals) ? day.meals.length : 0),
    0,
  );
  return [
    ...(first && last
      ? [`${t('assistant.dates')}: ${first === last ? first : `${first} – ${last}`}`]
      : []),
    `${argumentLabel(t, 'meals')}: ${String(meals)}`,
  ];
}

/** What a long value holds, in a few lines: a plan's dates and meals, then how many records of each kind. */
export function summariseArgument(t: TFunction, lang: string, value: unknown): string[] {
  if (Array.isArray(value)) return [String(value.length)];
  if (!isRecord(value)) return [];
  const { schedule, ...rest } = value;
  return [
    ...(isRows(schedule) ? scheduleLines(t, lang, schedule) : []),
    ...Object.entries(rest)
      .filter(([, field]) => Array.isArray(field))
      .map(([key, field]) => `${argumentLabel(t, key)}: ${String((field as unknown[]).length)}`),
  ];
}
