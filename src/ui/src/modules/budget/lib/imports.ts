import { EXPENSE_CATEGORIES } from '../types';

import { sumMinor } from './limits';
import { normalizeAmount } from './money';

import type { Account, ExpenseCategory, ImportRowInput, StatementCandidate } from '../types';

/** One candidate as the user reviews it. */
export interface ReviewRow {
  candidate: StatementCandidate;
  selected: boolean;
  category: ExpenseCategory;
  /**
   * The category is a deliberate choice: a learned suggestion the user kept, or one they picked.
   * Only these rows send `merchantKey`, so an untouched `Other` never overwrites a learned rule.
   */
  categoryChosen: boolean;
  description: string;
  /** API decimal string in the budget's currency; `null` until the person enters one for a foreign row. */
  amount: string | null;
  /** What the person typed as the amount of a foreign row. */
  amountText: string;
  /** Envelope chosen for this row only; absent means the import's envelope. */
  accountId?: string | undefined;
}

/** Who pays, applied to every row that goes to a shared envelope. */
export interface ImportParties {
  fundingSource: 'Individual' | 'HouseholdFunds';
  paidByPersonId: string;
  participantIds: string[];
}

const isCategory = (value: string | null): value is ExpenseCategory =>
  (EXPENSE_CATEGORIES as readonly string[]).includes(value ?? '');

/** Already-imported rows can never be sent; a possible duplicate can, after an explicit tick. */
export function isSelectable(candidate: StatementCandidate): boolean {
  return candidate.status !== 'AlreadyImported';
}

/** A payment in the budget's currency. Cash and foreign rows are ticked one by one, never in bulk. */
export function isOrdinary(candidate: StatementCandidate): boolean {
  return candidate.kind === 'Expense' && candidate.originalCurrency === null;
}

/** Whether the row can be ticked: a foreign one only once it has an amount, which the row also checks for a duplicate. */
export function canTick(row: ReviewRow): boolean {
  return isSelectable(row.candidate) && row.amount !== null;
}

/** The change that typing an amount makes. The tick goes: another amount can be another possible duplicate. */
export function amountChange(text: string, currency: string): Partial<ReviewRow> {
  return { amountText: text, amount: normalizeAmount(text, currency), selected: false };
}

/**
 * Review rows for a preview. New ordinary rows start selected; all others unselected. When the
 * statement is previewed again, edits to a row with the same source key are kept, and its tick
 * too unless the status changed. A foreign row loses it: the preview does not compare its amount,
 * so its status does not tell of a duplicate entered since.
 */
export function reviewRows(
  candidates: StatementCandidate[],
  previous: ReviewRow[] = [],
): ReviewRow[] {
  const before = new Map(previous.map((r) => [r.candidate.sourceKey, r]));
  return candidates.map((candidate) => {
    const kept = before.get(candidate.sourceKey);
    const suggested = isCategory(candidate.suggestedCategory) ? candidate.suggestedCategory : null;
    return {
      candidate,
      // A tick carries over only while the status is the same: a row that turned into a possible
      // duplicate needs a fresh, explicit "keep both".
      selected:
        isSelectable(candidate) &&
        (kept?.candidate.status === candidate.status && candidate.originalCurrency === null
          ? kept.selected
          : candidate.status === 'New' && isOrdinary(candidate)),
      category: kept?.category ?? suggested ?? 'Other',
      categoryChosen: kept?.categoryChosen ?? suggested !== null,
      description: kept?.description ?? candidate.description,
      amount: candidate.amount ?? kept?.amount ?? null,
      amountText: kept?.amountText ?? '',
      accountId: kept?.accountId,
    };
  });
}

/**
 * The selected rows as the import request sends them, in display order. A row in a personal envelope
 * carries no payer or split. A suggestion was learned in the import envelope's privacy scope, so an
 * untouched one does not teach another scope (`bank-import.md` §5.1).
 */
export function importRows(
  rows: ReviewRow[],
  parties: ImportParties | null,
  accounts: Account[] = [],
  defaultId?: string,
): ImportRowInput[] {
  const base = accounts.find((a) => a.id === defaultId);
  return rows
    .filter((r) => r.selected && isSelectable(r.candidate))
    .flatMap((r) => {
      if (r.amount === null) return [];
      const target = accounts.find((a) => a.id === (r.accountId ?? defaultId));
      const rowParties = target?.visibility === 'Personal' ? null : parties;
      const sameScope =
        target?.visibility === base?.visibility && target?.ownerPersonId === base?.ownerPersonId;
      const description = r.description.trim();
      const split = rowParties?.fundingSource === 'Individual';
      const learn = r.categoryChosen && (sameScope || r.category !== r.candidate.suggestedCategory);
      return {
        sourceKey: r.candidate.sourceKey,
        amount: r.amount,
        occurredOn: r.candidate.occurredOn,
        category: r.category,
        fundingSource: rowParties?.fundingSource ?? null,
        paidByPersonId: split ? rowParties.paidByPersonId : null,
        participantIds: split ? rowParties.participantIds : null,
        description: description.length > 0 ? description : null,
        ...(learn && r.candidate.merchantKey ? { merchantKey: r.candidate.merchantKey } : {}),
        ...(r.candidate.merchant ? { merchant: r.candidate.merchant } : {}),
        ...(r.accountId ? { accountId: r.accountId } : {}),
      };
    });
}

const ROW_KEY = /^Rows\[(\d+)\](?:\.\w+)?$/;
const ROW_DETAIL = /^Rows\[(\d+)\]: (.+)$/s;

/**
 * Per-row messages from a rejected import, keyed by source key. The API names rows by their
 * index in the request (`Rows[3].Amount`, or `Rows[3]: …` in a business-rule detail).
 */
export function rowErrors(problem: unknown, sent: ImportRowInput[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const add = (index: number, message: string) => {
    const key = sent[index]?.sourceKey;
    if (key) result.set(key, [...(result.get(key) ?? []), message]);
  };
  if (typeof problem !== 'object' || problem === null) return result;
  if ('errors' in problem && typeof problem.errors === 'object' && problem.errors !== null) {
    for (const [field, messages] of Object.entries(problem.errors)) {
      const match = ROW_KEY.exec(field);
      if (match && Array.isArray(messages))
        messages.forEach((m) => {
          add(Number(match[1]), String(m));
        });
    }
  }
  if ('detail' in problem && typeof problem.detail === 'string') {
    const match = ROW_DETAIL.exec(problem.detail);
    if (match) add(Number(match[1]), match[2] ?? '');
  }
  return result;
}

export const IMPORT_FILTERS = ['all', 'new', 'duplicates', 'errors'] as const;
export type ImportFilter = (typeof IMPORT_FILTERS)[number];

/** `duplicates` is every row that is not new, so each row is under one of the two. */
export function matchesFilter(
  row: ReviewRow,
  filter: ImportFilter,
  errors: Map<string, string[]>,
): boolean {
  if (filter === 'errors') return errors.has(row.candidate.sourceKey);
  if (filter === 'all') return true;
  return (row.candidate.status === 'New') === (filter === 'new');
}

/** The amounts added up in minor units, as an API decimal string. */
export function selectedTotal(rows: readonly Pick<ImportRowInput, 'amount'>[]): string {
  const total = sumMinor(rows.map((r) => r.amount));
  return `${String(total / 100n)}.${String(total % 100n).padStart(2, '0')}`;
}

/** Line numbers in order, a run of neighbours written as a range: `4–6, 9`. */
export function lineRanges(lines: readonly number[]): string {
  const ranges: [number, number][] = [];
  for (const line of [...lines].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && line === last[1] + 1) last[1] = line;
    else ranges.push([line, line]);
  }
  return ranges
    .map(([from, to]) => (from === to ? String(from) : `${String(from)}–${String(to)}`))
    .join(', ');
}

/** The row count and limit of a statement refused for its length; `null` for any other refusal. */
export function rowLimit(problem: unknown): { total: number; max: number } | null {
  if (typeof problem !== 'object' || problem === null) return null;
  if (!('code' in problem) || problem.code !== 'budget.statement_too_many_rows') return null;
  if (!('rowCount' in problem) || !('maxRows' in problem)) return null;
  const { rowCount, maxRows } = problem;
  return typeof rowCount === 'number' && typeof maxRows === 'number'
    ? { total: rowCount, max: maxRows }
    : null;
}
