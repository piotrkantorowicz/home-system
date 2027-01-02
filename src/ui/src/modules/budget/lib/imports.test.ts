import { describe, expect, it } from 'vitest';

import {
  amountChange,
  canTick,
  importRows,
  lineRanges,
  matchesFilter,
  reviewRows,
  rowErrors,
  selectedTotal,
} from './imports';

import type { StatementCandidate } from '../types';

const candidate = (key: string, status: string, overrides: Partial<StatementCandidate> = {}) =>
  ({
    lineNumber: 1,
    sourceKey: key,
    occurredOn: '2026-10-18',
    amount: '12.50',
    description: `Shop ${key}`,
    merchantKey: `SHOP ${key}`,
    merchant: `Shop ${key}`,
    suggestedCategory: null,
    status,
    kind: 'Expense',
    originalAmount: null,
    originalCurrency: null,
    matches: [],
    ...overrides,
  }) satisfies StatementCandidate;

describe('reviewRows', () => {
  it('selects new rows, leaves duplicates for an explicit tick and uses a learned category', () => {
    const rows = reviewRows([
      candidate('a', 'New', { suggestedCategory: 'Health' }),
      candidate('b', 'PossibleDuplicate'),
      candidate('c', 'AlreadyImported'),
    ]);

    expect(rows.map((r) => [r.selected, r.category, r.categoryChosen])).toEqual([
      [true, 'Health', true],
      [false, 'Other', false],
      [false, 'Other', false],
    ]);
  });

  it('keeps edits for the same source key when the statement is previewed again', () => {
    const first = reviewRows([candidate('a', 'New')]).map((r) => ({
      ...r,
      description: 'Edited',
      category: 'Leisure' as const,
      categoryChosen: true,
    }));

    const again = reviewRows([candidate('a', 'New'), candidate('b', 'New')], first);

    expect(again[0]).toMatchObject({ description: 'Edited', category: 'Leisure' });
    expect(again[1]).toMatchObject({ description: 'Shop b', category: 'Other' });
  });

  it('drops a tick when a row comes back as a possible duplicate', () => {
    const first = reviewRows([candidate('a', 'New'), candidate('b', 'PossibleDuplicate')]).map(
      (r) => ({ ...r, selected: true }),
    );

    const again = reviewRows(
      [candidate('a', 'PossibleDuplicate'), candidate('b', 'PossibleDuplicate')],
      first,
    );

    expect(again.map((r) => r.selected)).toEqual([false, true]);
  });
});

describe('cash and foreign rows', () => {
  const foreign = candidate('f', 'New', {
    amount: null,
    originalAmount: '12.00',
    originalCurrency: 'GBP',
  });

  it('start unticked, and a foreign one cannot be ticked before it has an amount', () => {
    const rows = reviewRows([candidate('c', 'New', { kind: 'Cash' }), foreign]);

    expect(rows.map((r) => [r.selected, canTick(r)])).toEqual([
      [false, true],
      [false, false],
    ]);
  });

  it('send the entered amount, and lose the tick with it', () => {
    const typed = reviewRows([foreign]).map((r) => ({
      ...r,
      ...amountChange('61,40', 'PLN'),
      selected: true,
    }));

    expect(importRows(typed, null).map((r) => r.amount)).toEqual(['61.40']);
    expect(typed.map((r) => ({ ...r, ...amountChange('61,4x', 'PLN') }))[0]).toMatchObject({
      amount: null,
      amountText: '61,4x',
      selected: false,
    });
    expect(typed.map((r) => ({ ...r, ...amountChange('61,50', 'PLN') }))[0]).toMatchObject({
      amount: '61.50',
      selected: false,
    });
    const untyped = reviewRows([foreign]).map((r) => ({ ...r, selected: true }));
    expect(importRows(untyped, null)).toEqual([]);
  });

  it('keep the entered amount but not the tick when the statement is previewed again', () => {
    const typed = reviewRows([foreign]).map((r) => ({
      ...r,
      ...amountChange('61,40', 'PLN'),
      selected: true,
    }));

    expect(reviewRows([foreign], typed)[0]).toMatchObject({
      amount: '61.40',
      amountText: '61,40',
      selected: false,
    });
  });
});

describe('importRows', () => {
  it('sends selected rows with edits, and a merchant key only for a deliberate category', () => {
    const rows = reviewRows([
      candidate('a', 'New', { suggestedCategory: 'Health' }),
      candidate('b', 'New'),
      candidate('c', 'AlreadyImported'),
    ]).map((r) => (r.candidate.sourceKey === 'b' ? { ...r, description: '  ' } : r));

    const sent = importRows(rows, {
      fundingSource: 'Individual',
      paidByPersonId: 'me',
      participantIds: ['me', 'bea'],
    });

    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ sourceKey: 'a', category: 'Health', merchantKey: 'SHOP a' });
    expect(sent[1]).not.toHaveProperty('merchantKey');
    expect(sent.map((r) => r.merchant)).toEqual(['Shop a', 'Shop b']);
    expect(sent[1]).toMatchObject({
      sourceKey: 'b',
      description: null,
      paidByPersonId: 'me',
      participantIds: ['me', 'bea'],
    });
  });

  it('sends no payer or split for household funds or a personal envelope', () => {
    const rows = reviewRows([candidate('a', 'New')]);

    expect(
      importRows(rows, {
        fundingSource: 'HouseholdFunds',
        paidByPersonId: 'me',
        participantIds: ['me'],
      })[0],
    ).toMatchObject({
      fundingSource: 'HouseholdFunds',
      paidByPersonId: null,
      participantIds: null,
    });
    expect(importRows(rows, null)[0]).toMatchObject({ fundingSource: null, paidByPersonId: null });
  });
});

describe('rowErrors', () => {
  const sent = importRows(reviewRows([candidate('a', 'New'), candidate('b', 'New')]), null);

  it('maps validation keys and a business-rule detail to the rows that were sent', () => {
    expect(
      rowErrors({ errors: { 'Rows[1].Amount': ['Bad amount.'], AccountId: ['x'] } }, sent),
    ).toEqual(new Map([['b', ['Bad amount.']]]));
    expect(rowErrors({ detail: 'Rows[0]: Participants must be adults.' }, sent)).toEqual(
      new Map([['a', ['Participants must be adults.']]]),
    );
  });

  it('ignores anything that does not name a row', () => {
    expect(rowErrors({ detail: 'This envelope is archived.' }, sent).size).toBe(0);
    expect(rowErrors(undefined, sent).size).toBe(0);
  });
});

describe('selectedTotal', () => {
  it('adds the amounts in minor units', () => {
    const rows = [{ amount: '0.10' }, { amount: '0.20' }, { amount: '90071992547409.93' }];

    expect(selectedTotal(rows)).toBe('90071992547410.23');
  });
});

describe('matchesFilter', () => {
  it('puts every row that is not new with the duplicates', () => {
    const rows = reviewRows(
      ['New', 'PossibleDuplicate', 'AlreadyImported', 'VoidedEarlier'].map((s) => candidate(s, s)),
    );
    const shown = (filter: 'new' | 'duplicates') =>
      rows.filter((r) => matchesFilter(r, filter, new Map())).map((r) => r.candidate.sourceKey);

    expect(shown('new')).toEqual(['New']);
    expect(shown('duplicates')).toEqual(['PossibleDuplicate', 'AlreadyImported', 'VoidedEarlier']);
  });
});

describe('lineRanges', () => {
  it('writes consecutive lines as a range', () => {
    expect(lineRanges([9, 4, 5, 6, 11, 12])).toBe('4–6, 9, 11–12');
  });
});
