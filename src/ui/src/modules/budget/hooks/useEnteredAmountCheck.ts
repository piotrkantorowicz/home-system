import { useEffect, useState } from 'react';

import { useExpensesQuery } from '../api/queries';
import { shiftDays } from '../lib/dates';
import { normalizeAmount } from '../lib/money';

import type { ReviewRow } from '../lib/imports';
import type { Expense } from '../types';

/** The same window as the preview's own check (`bank-import.md` §4.3). */
const DUPLICATE_WINDOW_DAYS = 2;
const TYPING_PAUSE_MS = 300;

export type EnteredAmountCheck =
  | { status: 'empty' | 'refused' | 'checking' | 'clear' }
  /** `match` is from an older check: still worth seeing when the newest one was not made. */
  | { status: 'failed'; match?: Expense }
  | { status: 'duplicate'; match: Expense };

/**
 * The duplicate check of a row in another currency: the preview could not make it without the amount.
 * It waits for a pause in typing, so that half an amount is neither looked up nor called wrong.
 */
export function useEnteredAmountCheck(row: ReviewRow, currency: string): EnteredAmountCheck {
  const { amountText: text, candidate } = row;
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(text);
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  const amount = normalizeAmount(settled, currency);
  const query = useExpensesQuery(
    {
      amount: amount ?? '',
      from: shiftDays(candidate.occurredOn, -DUPLICATE_WINDOW_DAYS),
      to: shiftDays(candidate.occurredOn, DUPLICATE_WINDOW_DAYS),
      page: 1,
      pageSize: 1,
    },
    amount !== null,
  );

  if (text.trim() === '') return { status: 'empty' };
  if (settled !== text) {
    if (row.amount !== null) return { status: 'checking' };
    // Still the refused amount, being corrected. Otherwise a new one, not finished yet.
    return { status: amount === null && settled.trim() !== '' ? 'refused' : 'empty' };
  }
  if (amount === null) return { status: 'refused' };
  if (query.isPending || query.isFetching) return { status: 'checking' };
  // The app's query client keeps the older answer of a refetch that failed and calls it a success.
  // That answer may be out of date, so only the times tell that the last check was not made.
  const lastFailed = query.errorUpdatedAt > 0 && query.errorUpdatedAt >= query.dataUpdatedAt;
  if (query.isError) return { status: 'failed' };
  const match = query.data.items[0];
  if (lastFailed) return match ? { status: 'failed', match } : { status: 'failed' };
  return match ? { status: 'duplicate', match } : { status: 'clear' };
}
