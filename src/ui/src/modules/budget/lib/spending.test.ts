import { describe, expect, it } from 'vitest';

import { spendingByEnvelope } from './spending';

const envelope = (accountId: string, spent: string) => ({ accountId, name: accountId, spent });

describe('spendingByEnvelope', () => {
  it('ranks envelopes over the whole range and groups the rest', () => {
    const result = spendingByEnvelope([
      { month: '2026-11', envelopes: [envelope('a', '50.00'), envelope('b', '1.00')] },
      {
        month: '2026-12',
        envelopes: [
          envelope('b', '100.00'),
          envelope('c', '30.00'),
          envelope('d', '20.00'),
          envelope('e', '0.00'),
        ],
      },
    ]);

    expect(result.top.map((t) => t.accountId)).toEqual(['b', 'a', 'c']);
    expect(result.hasOther).toBe(true);
    expect(result.months[1]).toEqual({
      month: '2026-12',
      amounts: [10000n, 0n, 3000n],
      other: 2000n,
      total: 15000n,
    });
    expect(result.max).toBe(15000n);
  });

  it('keeps a month without spending as an empty entry', () => {
    const result = spendingByEnvelope([{ month: '2026-07', envelopes: [] }]);

    expect(result.months).toEqual([{ month: '2026-07', amounts: [], other: 0n, total: 0n }]);
    expect(result).toMatchObject({ top: [], hasOther: false, max: 0n });
  });
});
