import { describe, expect, it } from 'vitest';

import { shoppingRanges } from './week';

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
