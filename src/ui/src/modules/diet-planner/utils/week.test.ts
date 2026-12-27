import { describe, expect, it } from 'vitest';

import { shoppingRanges, SHORT_WEEK_DAYS, shortWeek } from './week';

const at = (day: number) => new Date(2026, 9, day, 15, 30);

describe('shoppingRanges', () => {
  // 7 October 2026 is a Wednesday.
  it.each([
    ['monday', { from: '2026-10-05', to: '2026-10-11' }, { from: '2026-10-12', to: '2026-10-18' }],
    ['sunday', { from: '2026-10-04', to: '2026-10-10' }, { from: '2026-10-11', to: '2026-10-17' }],
  ] as const)('follows a week that starts on %s', (weekStart, thisWeek, nextWeek) => {
    expect(shoppingRanges(at(7), weekStart)).toEqual({
      next7Days: { from: '2026-10-07', to: '2026-10-13' },
      thisWeek,
      nextWeek,
      initial: thisWeek,
    });
  });

  it.each([
    ['monday', 10, '2026-10-05'],
    ['monday', 11, '2026-10-12'],
    ['monday', 12, '2026-10-12'],
    ['sunday', 9, '2026-10-04'],
    ['sunday', 10, '2026-10-11'],
    ['sunday', 11, '2026-10-11'],
  ] as const)(
    'with a week from %s, opens on 2026-10-%i with the week of %s',
    (weekStart, day, from) => {
      expect(shoppingRanges(at(day), weekStart).initial.from).toBe(from);
    },
  );

  it('keeps whole days when the clocks change', () => {
    expect(shoppingRanges(at(21), 'monday').nextWeek).toEqual({
      from: '2026-10-26',
      to: '2026-11-01',
    });
  });
});

describe('shortWeek', () => {
  it.each([0, 1, 2, 3, 4, 5, 6])('shows three days of the week, day %i among them', (day) => {
    const { start } = shortWeek(day);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(start + SHORT_WEEK_DAYS).toBeLessThanOrEqual(7);
    expect(day - start).toBeGreaterThanOrEqual(0);
    expect(day - start).toBeLessThan(SHORT_WEEK_DAYS);
  });

  it('starts on the selected day while the week has three days left', () => {
    expect([0, 1, 2, 3, 4].map((day) => shortWeek(day).start)).toEqual([0, 1, 2, 3, 4]);
  });

  it('leads to the first of the days it then shows', () => {
    for (const day of [0, 1, 2, 3, 4, 5, 6]) {
      const { previous, next } = shortWeek(day);
      for (const target of [previous, next]) {
        const inWeek = (target + 7) % 7;
        expect(shortWeek(inWeek).start).toBe(inWeek);
      }
    }
  });

  it.each(['next', 'previous'] as const)('skips no day on the way to the %s weeks', (step) => {
    for (const from of [0, 1, 2, 3, 4, 5, 6]) {
      const seen = new Set<number>();
      let week = 0;
      let day = from;
      for (let i = 0; i < 8; i++) {
        const short = shortWeek(day);
        for (let shown = 0; shown < SHORT_WEEK_DAYS; shown++)
          seen.add(week * 7 + short.start + shown);
        const target = week * 7 + short[step];
        week = Math.floor(target / 7);
        day = target - week * 7;
      }
      const days = [...seen].toSorted((a, b) => a - b);
      expect(days.at(-1)).toBe((days[0] ?? 0) + days.length - 1);
    }
  });
});
