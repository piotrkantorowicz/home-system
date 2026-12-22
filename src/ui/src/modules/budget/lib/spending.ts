import { sumMinor } from './limits';

/** Envelopes drawn in their own colour; the rest are added up as "Other". */
export const TOP_ENVELOPES = 3;

export interface MonthSpending {
  month: string;
  envelopes: readonly { accountId: string; name: string; spent: string }[];
}

export interface SpendingByEnvelope {
  /** The biggest spenders over the whole range, biggest first. */
  top: { accountId: string; name: string }[];
  /** Whether anything falls outside `top`. */
  hasOther: boolean;
  months: {
    month: string;
    /** Minor units, in the order of `top`. */
    amounts: bigint[];
    other: bigint;
    total: bigint;
  }[];
  /** The largest month total, for scaling. */
  max: bigint;
}

export function spendingByEnvelope(data: readonly MonthSpending[]): SpendingByEnvelope {
  const totals = new Map<string, { name: string; total: bigint }>();
  for (const { envelopes } of data) {
    for (const e of envelopes) {
      const total = (totals.get(e.accountId)?.total ?? 0n) + sumMinor([e.spent]);
      totals.set(e.accountId, { name: e.name, total });
    }
  }
  const ranked = [...totals]
    .filter(([, e]) => e.total > 0n)
    .sort(([, a], [, b]) =>
      a.total === b.total ? a.name.localeCompare(b.name) : a.total > b.total ? -1 : 1,
    );
  const top = ranked.slice(0, TOP_ENVELOPES).map(([accountId, e]) => ({ accountId, name: e.name }));
  const months = data.map(({ month, envelopes }) => {
    const total = sumMinor(envelopes.map((e) => e.spent));
    const amounts = top.map((t) =>
      sumMinor(envelopes.filter((e) => e.accountId === t.accountId).map((e) => e.spent)),
    );
    return { month, amounts, other: amounts.reduce((rest, n) => rest - n, total), total };
  });
  const max = months.reduce((m, x) => (x.total > m ? x.total : m), 0n);
  return { top, hasOther: ranked.length > top.length, months, max };
}
