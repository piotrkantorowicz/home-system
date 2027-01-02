import { MoneyText } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';

import { useAccountsQuery } from '../api/queries';
import { useCategories } from '../hooks/useCategories';
import { buildTimeline, type FieldChange } from '../lib/history';

import type { Expense, ExpenseLine } from '../types';

export interface ExpenseHistoryProps {
  history: NonNullable<Expense['history']>;
  currency: string;
  myPersonId: string | null;
}

function Money({ amount, currency }: { amount: string; currency: string }) {
  return <MoneyText amount={amount} currency={currency} />;
}

function ChangeLine({ change, currency }: { change: FieldChange; currency: string }) {
  const { t } = useTranslation('budget');
  const { date: formatDate } = useFormat();
  const accounts = useAccountsQuery();
  const categories = useCategories();
  if (change.field === 'voided') return <>{t('field_voided')}</>;
  if (change.field === 'lines') {
    const view = (lines: ExpenseLine[]) =>
      lines.length === 1
        ? categories.namesOf({ lines })
        : lines.map((line, i) => (
            <Fragment key={line.category}>
              {i > 0 && ', '}
              {categories.name(line.category)} <Money amount={line.amount} currency={currency} />
            </Fragment>
          ));
    return (
      <>
        {t('field_category')} <del className="text-muted-foreground">{view(change.from)}</del> →{' '}
        <strong>{view(change.to)}</strong>
      </>
    );
  }
  const label =
    change.field === 'share' ? t('field_share', { name: change.name }) : t(`field_${change.field}`);
  const money =
    change.field === 'amount' || change.field === 'each_share' || change.field === 'share';
  const view = (value: string) => {
    if (money) return <Money amount={value} currency={currency} />;
    if (change.field === 'envelope') return accounts.data?.find((a) => a.id === value)?.name ?? '—';
    if (!value) return t('history_empty_value');
    if (change.field === 'occurredOn') return formatDate(value);
    return change.field === 'category' ? categories.name(value) : value;
  };
  return (
    <>
      {label} <del className="text-muted-foreground">{view(change.from)}</del> →{' '}
      <strong>{view(change.to)}</strong>
    </>
  );
}

/** The revision timeline: newest first, with only the fields each revision changed. */
export function ExpenseHistory({ history, currency, myPersonId }: ExpenseHistoryProps) {
  const { t } = useTranslation('budget');
  const { dateTime } = useFormat();
  const categories = useCategories();

  return (
    <ol className="bg-card divide-border divide-y overflow-hidden rounded-lg border">
      {buildTimeline(history).map(({ revision: r, changes }) => {
        const name = r.actorPersonId === myPersonId ? t('you').toLowerCase() : r.actorDisplayName;
        const title =
          changes === null
            ? r.operation === 'Import'
              ? 'history_imported'
              : 'history_added'
            : r.operation === 'Void'
              ? 'history_voided'
              : 'history_corrected';
        return (
          <li key={String(r.revisionNumber)} className="p-4 text-sm">
            <p className="font-semibold">{t(title, { name, when: dateTime(r.createdAt) })}</p>
            {r.reason && <p className="text-text-2">“{r.reason}”</p>}
            {changes === null ? (
              <p>
                {r.snapshot.description?.trim()
                  ? r.snapshot.description.trim()
                  : categories.namesOf(r.snapshot)}{' '}
                · <Money amount={r.snapshot.amount} currency={currency} />
              </p>
            ) : changes.length === 0 ? (
              <p className="text-text-2">{t('history_no_changes')}</p>
            ) : (
              <ul>
                {changes.map((c, i) => (
                  <li key={`${c.field}-${String(i)}`}>
                    <ChangeLine change={c} currency={currency} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
