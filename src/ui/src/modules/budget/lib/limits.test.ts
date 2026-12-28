import { describe, expect, it } from 'vitest';

import {
  canCopyLimits,
  limitStatus,
  matchesLimitFilter,
  monthDelta,
  orderEnvelopes,
} from './limits';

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

describe('orderEnvelopes', () => {
  const env = (name: string, spent: string, limit: string | null, accountId = name) => ({
    accountId,
    name,
    isArchived: false,
    spent,
    limit,
  });
  const archived = (...args: Parameters<typeof env>) => ({ ...env(...args), isArchived: true });
  const names = (list: { name: string }[]) => list.map((e) => e.name);

  it('lists over the limit, near it, with spending, then the rest', () => {
    const { listed, empty } = orderEnvelopes(
      [
        env('a unused limit', '0.00', '10.00'),
        env('b spending, no limit', '1.00', null),
        env('c near', '8.00', '10.00'),
        env('d over', '10.01', '10.00'),
        env('e spending under limit', '7.99', '10.00'),
        env('f empty', '0.00', null),
      ],
      'en',
    );
    expect(names(listed)).toEqual([
      'd over',
      'c near',
      'b spending, no limit',
      'e spending under limit',
      'a unused limit',
    ]);
    expect(names(empty)).toEqual(['f empty']);
  });

  it('lists an archived envelope over its limit below every active one', () => {
    const { listed } = orderEnvelopes(
      [
        archived('a archived over', '12.00', '10.00'),
        env('b unused limit', '0.00', '10.00'),
        env('c spending', '1.00', null),
        env('d near', '8.00', '10.00'),
      ],
      'en',
    );
    expect(names(listed)).toEqual(['d near', 'c spending', 'b unused limit', 'a archived over']);
  });

  it('orders archived envelopes among themselves by importance, then name', () => {
    const { listed } = orderEnvelopes(
      [
        archived('a unused limit', '0.00', '10.00'),
        archived('c spending', '1.00', null),
        archived('b spending', '1.00', null),
        archived('d near', '8.00', '10.00'),
        archived('e over', '10.01', '10.00'),
        env('f active', '1.00', null),
      ],
      'en',
    );
    expect(names(listed)).toEqual([
      'f active',
      'e over',
      'd near',
      'b spending',
      'c spending',
      'a unused limit',
    ]);
  });

  it('counts a spent limit as near and any spending against a zero limit as over', () => {
    const { listed } = orderEnvelopes(
      [env('a used up', '10.00', '10.00'), env('b zero', '0.01', '0.00')],
      'en',
    );
    expect(names(listed)).toEqual(['b zero', 'a used up']);
  });

  it('keeps an untouched zero limit listed, as it is a limit', () => {
    const { listed, empty } = orderEnvelopes([env('zero', '0.00', '0.00')], 'en');
    expect(names(listed)).toEqual(['zero']);
    expect(empty).toEqual([]);
  });

  it('counts a negative total as spending, with or without a limit', () => {
    const { listed, empty } = orderEnvelopes(
      [
        env('a unused', '0.00', '10.00'),
        env('b refund', '-5.00', '10.00'),
        env('c refund, no limit', '-5.00', null),
      ],
      'en',
    );
    expect(names(listed)).toEqual(['b refund', 'c refund, no limit', 'a unused']);
    expect(empty).toEqual([]);
  });

  it('sorts inside a group by name in the given language, then by id', () => {
    const list = [
      env('Żłobek', '0.00', null),
      env('Zakupy', '0.00', null),
      env('łazienka', '0.00', null, '2'),
      env('Łazienka', '0.00', null, '1'),
      env('Lody', '0.00', null),
    ];
    const ids = (input: typeof list) => orderEnvelopes(input, 'pl').empty.map((e) => e.accountId);
    const expected = ids(list);
    expect(names(orderEnvelopes(list, 'pl').empty).map((n) => n.toLowerCase())).toEqual([
      'lody',
      'łazienka',
      'łazienka',
      'zakupy',
      'żłobek',
    ]);
    expect(ids(list.toReversed())).toEqual(expected);
  });
});

describe('canCopyLimits', () => {
  const envelope = (accountId: string, limit: string | null, isArchived = false) => ({
    accountId,
    limit,
    isArchived,
  });

  it('offers a copy while an envelope without a limit had one the month before', () => {
    const now = [envelope('food', '5.00'), envelope('fun', null)];
    const before = [envelope('food', '4.00'), envelope('fun', '0.00')];
    expect(canCopyLimits(now, before)).toBe(true);
  });

  it('offers nothing when only other envelopes had a limit', () => {
    const now = [envelope('food', '0.00'), envelope('fun', null)];
    const before = [envelope('food', '4.00'), envelope('fun', null)];
    expect(canCopyLimits(now, before)).toBe(false);
  });

  it('leaves out an archived envelope', () => {
    const now = [envelope('fun', null, true)];
    const before = [envelope('fun', '4.00', true)];
    expect(canCopyLimits(now, before)).toBe(false);
  });
});
