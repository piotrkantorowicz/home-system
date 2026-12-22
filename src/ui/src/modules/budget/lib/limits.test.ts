import { describe, expect, it } from 'vitest';

import { limitStatus, matchesLimitFilter, monthDelta } from './limits';

describe('limitStatus', () => {
  it('is exactly over by one cent', () => {
    expect(limitStatus('10.01', '10.00')).toMatchObject({ isOver: true, over: 1n });
  });
  it('is not over at the limit', () => {
    expect(limitStatus('10.00', '10.00')).toMatchObject({ isOver: false, left: 0n, percent: 100 });
  });
  it('treats a zero limit as a real limit', () => {
    expect(limitStatus('0.00', '0.00')).toMatchObject({ isOver: false, percent: 0 });
    expect(limitStatus('5.00', '0.00')).toMatchObject({ isOver: true, over: 500n, percent: 100 });
  });
  it('places the limit tick inside the bar when over', () => {
    expect(limitStatus('400.00', '200.00')?.limitAt).toBe(50);
  });
});

describe('monthDelta', () => {
  it('is the signed change in whole percent', () => {
    expect(monthDelta('108.00', '100.00')).toBe(8);
    expect(monthDelta('50.00', '100.00')).toBe(-50);
    expect(monthDelta('100.00', '100.00')).toBe(0);
  });
  it('is absent when the previous month had no spending', () => {
    expect(monthDelta('10.00', '0.00')).toBeNull();
  });
});

describe('matchesLimitFilter', () => {
  const at = (spent: string, limit: string | null = '100.00') => ({ spent, limit });

  it('takes over only past the limit', () => {
    expect(matchesLimitFilter(at('100.01'), 'over')).toBe(true);
    expect(matchesLimitFilter(at('100.00'), 'over')).toBe(false);
  });
  it('takes near from 80% up to the limit itself', () => {
    expect(matchesLimitFilter(at('79.99'), 'near')).toBe(false);
    expect(matchesLimitFilter(at('80.00'), 'near')).toBe(true);
    expect(matchesLimitFilter(at('100.00'), 'near')).toBe(true);
    expect(matchesLimitFilter(at('100.01'), 'near')).toBe(false);
  });
  it('keeps envelopes without a limit only under all', () => {
    expect(matchesLimitFilter(at('5.00', null), 'all')).toBe(true);
    expect(matchesLimitFilter(at('5.00', null), 'near')).toBe(false);
    expect(matchesLimitFilter(at('5.00', null), 'over')).toBe(false);
  });
});
