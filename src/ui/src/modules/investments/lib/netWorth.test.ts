import { describe, expect, it } from 'vitest';

import { changeOverRange, gainPercent, isStale, rangeFrom, trimEmpty } from './netWorth';

describe('isStale', () => {
  it('flags a balance only when it is older than 45 days', () => {
    expect(isStale('2026-08-27', '2026-10-11')).toBe(false);
    expect(isStale('2026-08-26', '2026-10-11')).toBe(true);
  });
});

describe('rangeFrom', () => {
  it('is the first day of the month the range ago', () => {
    expect(rangeFrom('2026-08-31', '6m')).toBe('2026-02-01');
    expect(rangeFrom('2026-10-11', '1y')).toBe('2025-10-01');
  });

  it('keeps "all" inside the ten years the server allows', () => {
    expect(rangeFrom('2026-10-11', 'all')).toBe('2016-11-01');
  });
});

describe('trimEmpty', () => {
  it('drops the months before the first balance, keeping incomplete ones', () => {
    const points = [
      { date: '2025-09-30', total: '0.00', incomplete: false },
      { date: '2025-10-31', total: '0.00', incomplete: true },
      { date: '2025-11-30', total: '0.00', incomplete: false },
    ];
    expect(trimEmpty(points)).toEqual(points.slice(1));
    expect(trimEmpty(points.slice(0, 1))).toEqual([]);
  });
});

describe('changeOverRange', () => {
  const point = (date: string, total: string, incomplete = false) => ({ date, total, incomplete });
  const points = [point('2025-10-31', '1000.00'), point('2026-10-11', '1250.50')];

  it('is the change from the start of the range with a percent', () => {
    expect(changeOverRange(points, '1y', '2026-10-11', '1250.50')).toEqual({
      amount: '250.50',
      percent: 25.1,
    });
    expect(changeOverRange(points, '1y', '2026-10-11', '800.00')).toEqual({
      amount: '-200.00',
      percent: -20,
    });
  });

  it('is unknown without an earlier value at the start of the range', () => {
    const late = [point('2025-10-31', '0.00'), ...points];
    expect(changeOverRange(late, '1y', '2026-10-11', '1')).toBeNull();
    expect(changeOverRange(points.slice(1), '1y', '2026-10-11', '1')).toBeNull();
    expect(changeOverRange([], '1y', '2026-10-11', '1')).toBeNull();
    expect(
      changeOverRange([point('2025-10-31', '5.00', true)], '1y', '2026-10-11', '1'),
    ).toBeNull();
  });

  it('starts "all" at the first balance', () => {
    const late = [point('2025-09-30', '0.00'), ...points];
    expect(changeOverRange(late, 'all', '2026-10-11', '1100.00')).toEqual({
      amount: '100.00',
      percent: 10,
    });
  });
});

describe('gainPercent', () => {
  it('is the gain against what was put in, signed', () => {
    expect(gainPercent('100.00', '200.00')).toBe(50);
    expect(gainPercent('-25.00', '200.00')).toBe(-12.5);
  });

  it('is null when nothing was put in', () => {
    expect(gainPercent('100.00', '0.00')).toBeNull();
    expect(gainPercent('100.00', '-50.00')).toBeNull();
  });
});
