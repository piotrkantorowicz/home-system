import { overspendMinor, toMinorUnits } from '@shared/lib/format';

export interface LimitStatus {
  /** Exact overspend in minor units; `0n` at or under the limit, so a zero limit with any spend is over. */
  over: bigint;
  /** Minor units left under the limit (negative when over). */
  left: bigint;
  isOver: boolean;
  /** Not over, but from {@link NEAR_LIMIT_PERCENT} of the limit up to the limit itself. */
  isNear: boolean;
  /** Share of the limit used, 0-100 (a zero limit reads 0 when untouched, 100 once spent). */
  percent: number;
  /** Where the limit sits on a bar sized to the larger of spent and limit, 0-100. */
  limitAt: number;
}

/** Share of a limit from which an envelope that is not over counts as near it. */
export const NEAR_LIMIT_PERCENT = 80;

/** Spent against a limit, in exact minor units — no tolerance band, no floats on money. */
export function limitStatus(spent: string, limit: string): LimitStatus | null {
  const s = toMinorUnits(spent);
  const l = toMinorUnits(limit);
  if (s === null || l === null) return null;
  const over = overspendMinor(s, l);
  const scale = s > l ? s : l;
  const ratio = (n: bigint) => (scale === 0n ? 0 : Number((n * 10000n) / scale) / 100);
  const isOver = over > 0n;
  const percent = ratio(s);
  return {
    over,
    left: l - s,
    isOver,
    isNear: !isOver && percent >= NEAR_LIMIT_PERCENT,
    percent,
    limitAt: ratio(l),
  };
}

/** Sum of two API decimals' minor units; unparseable input counts as 0. */
export function sumMinor(values: readonly string[]): bigint {
  return values.reduce((total, v) => total + (toMinorUnits(v) ?? 0n), 0n);
}

/** Change against the previous month in whole percent; `null` when that month had no spending. */
export function monthDelta(spent: string, previous: string): number | null {
  const before = sumMinor([previous]);
  if (before <= 0n) return null;
  return Math.round(Number(((sumMinor([spent]) - before) * 10000n) / before) / 100);
}

export const ENVELOPE_FILTERS = ['all', 'over', 'near'] as const;
export type EnvelopeFilter = (typeof ENVELOPE_FILTERS)[number];

export function matchesLimitFilter(
  envelope: { spent: string; limit: string | null },
  filter: EnvelopeFilter,
): boolean {
  if (filter === 'all') return true;
  const status = envelope.limit === null ? null : limitStatus(envelope.spent, envelope.limit);
  if (!status) return false;
  if (filter === 'over') return status.isOver;
  return status.isNear;
}

export interface OrderableEnvelope {
  accountId: string;
  name: string;
  isArchived: boolean;
  spent: string;
  limit: string | null;
}

/** The overview row's element id, to tell whether an envelope is on the page. */
export const envelopeRowId = (accountId: string) => `overview-envelope-${accountId}`;

/** Position on the overview: over the limit, near it, with spending, then the rest. */
function importance(envelope: OrderableEnvelope): number {
  if (matchesLimitFilter(envelope, 'over')) return 0;
  if (matchesLimitFilter(envelope, 'near')) return 1;
  return sumMinor([envelope.spent]) === 0n ? 3 : 2;
}

/**
 * Envelopes in overview order, by name in the app's language inside each group. Archived ones come
 * after all active ones, as nothing can be done about their limits there. Those with no spending
 * and no limit come apart, as the overview collapses them.
 */
export function orderEnvelopes<T extends OrderableEnvelope>(envelopes: T[], language: string) {
  const byName = new Intl.Collator(language);
  const sorted = envelopes.toSorted(
    (a, b) =>
      importance(a) - importance(b) ||
      byName.compare(a.name, b.name) ||
      a.accountId.localeCompare(b.accountId),
  );
  const isEmpty = (e: T) => e.limit === null && sumMinor([e.spent]) === 0n;
  const listed = sorted.filter((e) => !isEmpty(e));
  return {
    listed: [...listed.filter((e) => !e.isArchived), ...listed.filter((e) => e.isArchived)],
    empty: sorted.filter(isEmpty),
  };
}

export interface LimitedEnvelope {
  accountId: string;
  isArchived: boolean;
  limit: string | null;
}

/** An active envelope has no limit but had one the month before. `"0.00"` is a limit. */
export function canCopyLimits(envelopes: LimitedEnvelope[], previous: LimitedEnvelope[]) {
  const limitedBefore = new Set(previous.filter((e) => e.limit !== null).map((e) => e.accountId));
  return envelopes.some((e) => !e.isArchived && e.limit === null && limitedBefore.has(e.accountId));
}
