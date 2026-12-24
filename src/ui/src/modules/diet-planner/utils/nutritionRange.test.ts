import { describe, expect, it } from 'vitest';

import { buildNutritionRange, kcalSplit, rangeDates } from './nutritionRange';
import { buildWeekHistory } from './weekHistory';

const row = (date: string, calories: number, protein = 100, carbs = 200, fat = 70) => ({
  date,
  calories,
  protein,
  carbs,
  fat,
  fiber: 20,
});

describe('nutritionRange', () => {
  it('builds 7/30/90 contiguous days ending today across a month boundary', () => {
    expect(rangeDates('2026-10-02', 7)).toEqual([
      '2026-09-26',
      '2026-09-27',
      '2026-09-28',
      '2026-09-29',
      '2026-09-30',
      '2026-10-01',
      '2026-10-02',
    ]);
    expect(rangeDates('2026-10-04', 30)).toHaveLength(30);
    expect(rangeDates('2026-10-04', 90)[0]).toBe('2026-07-07');
  });

  it('averages the logged days before today, and keeps today as a row', () => {
    const dates = rangeDates('2026-10-04', 4);
    const r = buildNutritionRange(
      [row('2026-10-02T00:00:00', 1800), row('2026-10-03', 2300), row('2026-10-04', 900, 40)],
      dates,
      '2026-10-04',
      2000,
    );
    expect(r.loggedCount).toBe(3);
    expect(r.fullDays).toBe(2);
    expect(r.avgCalories).toBe(2050);
    expect(r.avgProtein).toBe(100);
    expect(r.days[0]?.row).toBeNull();
    expect(r.days[3]?.row?.calories).toBe(900);
  });

  it('counts over-target days beyond the 3% band, without today', () => {
    const r = buildNutritionRange(
      [row('2026-10-02', 1800), row('2026-10-03', 2300), row('2026-10-04', 3000)],
      rangeDates('2026-10-04', 4),
      '2026-10-04',
      2000,
    );
    expect(r.overDays).toBe(1);
    expect(r.avgOver).toBe(300);
  });

  it('has no averages when only today is logged', () => {
    const r = buildNutritionRange(
      [row('2026-10-04', 3000)],
      rangeDates('2026-10-04', 7),
      '2026-10-04',
      2000,
    );
    expect(r).toMatchObject({
      loggedCount: 1,
      fullDays: 0,
      avgCalories: null,
      avgProtein: null,
      avgCarbs: null,
      avgFat: null,
      overDays: 0,
      avgOver: null,
    });
  });

  it('gives the same averages and over days as the week card for the same rows', () => {
    const rows = [
      row('2026-09-28', 2060.4, 101.3),
      row('2026-09-30', 1800.4, 99.9),
      row('2026-10-01', 0, 0),
      row('2026-10-02', 2400.6, 130.2),
      row('2026-10-04', 700, 20),
    ];
    const range = buildNutritionRange(rows, rangeDates('2026-10-04', 7), '2026-10-04', 2000);
    const week = buildWeekHistory(rows, '2026-10-04', 2000);

    expect(range.fullDays).toBe(week.fullDays);
    expect(range.avgCalories).toBe(week.avgCalories);
    expect(range.avgProtein).toBe(week.avgProtein);
    expect(range.overDays).toBe(week.overDays);
  });

  it('has no averages or over days without data or a target', () => {
    const r = buildNutritionRange([], rangeDates('2026-10-04', 7), '2026-10-04', null);
    expect(r.avgCalories).toBeNull();
    expect(r.overDays).toBe(0);
  });

  it('splits calories by kcal, not grams, and sums to 100', () => {
    // 100 g protein = 400, 200 g carbs = 800, 70 g fat = 630 -> 1830 kcal
    expect(kcalSplit(100, 200, 70)).toEqual({ protein: 22, carbs: 44, fat: 34 });
    expect(kcalSplit(0, 0, 0)).toBeNull();
  });
});
