import { describe, expect, it } from 'vitest';

import { isWaterBehind, proteinDelta, weightSummary } from './todayKpis';

const day = (date: string, protein: number) => ({
  date,
  calories: 0,
  protein,
  carbs: 0,
  fat: 0,
  fiber: 0,
});
const entry = (date: string, weightKg: number) => ({
  id: date,
  date,
  weightKg,
  createdAt: `${date}T00:00:00Z`,
});

describe('proteinDelta', () => {
  it('subtracts yesterday, across a month boundary', () => {
    expect(proteinDelta([day('2026-11-30', 84), day('2026-12-01', 96)], '2026-12-01')).toBe(12);
  });

  it('is null when either day has nothing logged', () => {
    expect(proteinDelta([day('2026-12-01', 96)], '2026-12-01')).toBeNull();
    expect(proteinDelta([day('2026-11-30', 84)], '2026-12-01')).toBeNull();
  });
});

describe('weightSummary', () => {
  it('returns the latest weight and the change within the last 7 days', () => {
    const summary = weightSummary(
      [entry('2026-12-04', 81.4), entry('2026-11-27', 82), entry('2026-11-20', 90)],
      '2026-12-04',
    );
    expect(summary).toMatchObject({ latestKg: 81.4, latestDate: '2026-12-04' });
    expect(summary?.deltaKg).toBeCloseTo(-0.6);
  });

  it('has no change when the week holds fewer than two entries', () => {
    const summary = weightSummary([entry('2026-11-01', 82)], '2026-12-04');
    expect(summary).toMatchObject({ latestKg: 82, deltaKg: null });
  });

  it('is null without entries', () => {
    expect(weightSummary([], '2026-12-04')).toBeNull();
  });
});

describe('isWaterBehind', () => {
  it('compares against the share of the day that has passed', () => {
    const at = (hour: number) => new Date(2026, 11, 4, hour);
    expect(isWaterBehind(0, 2000, at(7))).toBe(false);
    expect(isWaterBehind(900, 2000, at(15))).toBe(true);
    expect(isWaterBehind(1000, 2000, at(15))).toBe(false);
    expect(isWaterBehind(1999, 2000, at(23))).toBe(true);
  });
});
