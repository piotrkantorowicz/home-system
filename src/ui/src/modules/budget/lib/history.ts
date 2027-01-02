import { toMinor } from './money';

import type { ExpenseLine, ExpenseRevision } from '../types';

type Snapshot = ExpenseRevision['snapshot'];

export type FieldChange =
  | {
      field:
        'envelope' | 'amount' | 'description' | 'merchant' | 'category' | 'occurredOn' | 'payer';
      from: string;
      to: string;
    }
  /** Instead of `category`, when the expense was split before or is now. */
  | { field: 'lines'; from: ExpenseLine[]; to: ExpenseLine[] }
  | { field: 'each_share'; from: string; to: string }
  | { field: 'share'; name: string; from: string; to: string }
  | { field: 'split_between'; from: string; to: string }
  | { field: 'voided' };

export interface RevisionEntry {
  revision: ExpenseRevision;
  /** `null` for the first revision, which is a summary rather than a diff. */
  changes: FieldChange[] | null;
}

const text = (value: string | null | undefined) => value?.trim() ?? '';

function categoryChanges(prev: Snapshot, next: Snapshot): FieldChange[] {
  if (prev.lines.length < 2 && next.lines.length < 2)
    return prev.category === next.category
      ? []
      : [{ field: 'category', from: prev.category, to: next.category }];
  const amounts = new Map(prev.lines.map((line) => [line.category, toMinor(line.amount)]));
  const same =
    prev.lines.length === next.lines.length &&
    next.lines.every((line) => amounts.get(line.category) === toMinor(line.amount));
  return same ? [] : [{ field: 'lines', from: prev.lines, to: next.lines }];
}

function shareChanges(prev: Snapshot, next: Snapshot): FieldChange[] {
  const before = new Map(prev.shares.map((s) => [s.personId, s]));
  const same =
    prev.shares.length === next.shares.length && next.shares.every((s) => before.has(s.personId));
  if (!same) {
    const names = (snap: Snapshot) => snap.shares.map((s) => s.personDisplayName).join(', ');
    return [{ field: 'split_between', from: names(prev), to: names(next) }];
  }
  const changed = next.shares.filter(
    (s) => toMinor(s.amount) !== toMinor(before.get(s.personId)?.amount ?? '0'),
  );
  if (changed.length === 0) return [];
  const equal = (snap: Snapshot) =>
    snap.shares.every((s) => toMinor(s.amount) === toMinor(snap.shares[0]?.amount ?? '0'));
  if (equal(prev) && equal(next))
    return [
      { field: 'each_share', from: prev.shares[0]?.amount ?? '', to: next.shares[0]?.amount ?? '' },
    ];
  return changed.map((s) => ({
    field: 'share',
    name: s.personDisplayName,
    from: before.get(s.personId)?.amount ?? '',
    to: s.amount,
  }));
}

/** The fields that differ between two consecutive snapshots; exact cents, a missing description equals an empty one. */
export function diffSnapshots(prev: Snapshot, next: Snapshot): FieldChange[] {
  const changes: FieldChange[] = [];
  if (prev.accountId !== next.accountId)
    changes.push({ field: 'envelope', from: prev.accountId, to: next.accountId });
  if (toMinor(prev.amount) !== toMinor(next.amount))
    changes.push({ field: 'amount', from: prev.amount, to: next.amount });
  if (text(prev.description) !== text(next.description))
    changes.push({
      field: 'description',
      from: text(prev.description),
      to: text(next.description),
    });
  if (text(prev.merchant) !== text(next.merchant))
    changes.push({ field: 'merchant', from: text(prev.merchant), to: text(next.merchant) });
  changes.push(...categoryChanges(prev, next));
  if (prev.occurredOn !== next.occurredOn)
    changes.push({ field: 'occurredOn', from: prev.occurredOn, to: next.occurredOn });
  if (prev.paidByPersonId !== next.paidByPersonId)
    changes.push({
      field: 'payer',
      from: prev.paidByDisplayName ?? '',
      to: next.paidByDisplayName ?? '',
    });
  changes.push(...shareChanges(prev, next));
  if (!prev.isVoided && next.isVoided) changes.push({ field: 'voided' });
  return changes;
}

/** Newest first, but each revision is compared with the one before it in time. */
export function buildTimeline(history: readonly ExpenseRevision[]): RevisionEntry[] {
  const chronological = history.toSorted(
    (a, b) => Number(a.revisionNumber) - Number(b.revisionNumber),
  );
  return chronological
    .map((revision, i) => {
      const prev = chronological[i - 1];
      return { revision, changes: prev ? diffSnapshots(prev.snapshot, revision.snapshot) : null };
    })
    .reverse();
}
