import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Badge,
  Button,
  EmptyState,
  MoneyText,
  PageContainer,
  PageHeader,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { Receipt } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useLocation } from 'react-router-dom';

import { errorStatus } from '../api/client';
import { useAccountsQuery, useBudgetQuery, useExpenseQuery } from '../api/queries';
import { ExpenseFormDialog } from '../components/ExpenseFormDialog';
import { ExpenseHistory } from '../components/ExpenseHistory';
import { VoidExpenseDialog } from '../components/VoidExpenseDialog';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { useCategories } from '../hooks/useCategories';
import { toMinor } from '../lib/money';

import type { ReactNode } from 'react';

/** Payer shares cycle through the chart series (series-4 is too pale on the track). */
const SHARE_FILLS = ['bg-series-2', 'bg-series-3', 'bg-highlight'] as const;

export default function ExpenseDetailPage() {
  const state = useLocation().state as { from?: unknown } | null;
  const from = typeof state?.from === 'string' && state.from.startsWith('?') ? state.from : '';
  const { t } = useTranslation('budget');
  const { id = '' } = useParams();
  const { level } = useBudgetAccess();
  const { myPersonId } = useHousehold();
  const { money: formatMoney, date: formatDate } = useFormat();
  const budget = useBudgetQuery();
  const accounts = useAccountsQuery();
  const categories = useCategories();
  const query = useExpenseQuery(id);
  const [dialog, setDialog] = useState<'correct' | 'void' | null>(null);
  const currency = budget.data?.currency ?? '';

  if (loadFailed(query))
    return (
      <PageContainer>
        <PageHeader title={t('expenses')} />
        {errorStatus(query.error) === 404 ? (
          <EmptyState
            icon={Receipt}
            title={t('expense_not_found_title')}
            description={t('expense_not_found')}
            action={{ label: t('back_to_expenses'), href: `/budget/expenses${from}` }}
          />
        ) : (
          <LoadError queries={[query]} />
        )}
      </PageContainer>
    );

  if (query.isPending || query.isError)
    return (
      <PageContainer>
        <PageHeader title={t('expenses')} />
        <p role="status">{t('loading')}</p>
      </PageContainer>
    );

  const expense = query.data;
  const account = accounts.data?.find((a) => a.id === expense.accountId);
  const category = categories.namesOf(expense);
  const title = expense.description?.trim() ? expense.description.trim() : category;
  const canChange =
    !expense.isVoided && (level === 'adult' || expense.addedByPersonId === myPersonId);
  const payer = expense.paidByDisplayName;
  const owed = expense.shares.find((s) => s.personId === myPersonId);
  const totalMinor = toMinor(expense.amount);
  const money = (amount: string) => formatMoney(amount, { currency });
  const sentence = !payer
    ? t('paid_from_household')
    : expense.paidByPersonId === myPersonId
      ? t('paid_sentence', { name: t('you') })
      : owed
        ? `${t('paid_sentence', { name: payer })} ${t('owe_sentence', { name: payer, amount: money(owed.amount) })}`
        : t('paid_sentence', { name: payer });

  const details: [label: string, value: ReactNode][] = [
    [t('detail_envelope'), account?.name ?? '—'],
    [
      t('detail_category'),
      expense.lines.length > 1 ? (
        <ul className="space-y-1">
          {expense.lines.map((line) => (
            <li key={line.category} className="flex max-w-xs justify-between gap-3">
              <span>{categories.name(line.category)}</span>
              <MoneyText amount={line.amount} currency={currency} />
            </li>
          ))}
        </ul>
      ) : (
        category
      ),
    ],
    [t('detail_date'), formatDate(expense.occurredOn)],
    ...(expense.merchant ? [[t('merchant'), expense.merchant] satisfies [string, string]] : []),
    [t('recorded_by_label'), expense.addedByDisplayName],
  ];

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumb={[{ label: t('expenses'), href: `/budget/expenses${from}` }, { label: title }]}
        subtitle={[category, account?.name, formatDate(expense.occurredOn)]
          .filter(Boolean)
          .join(' · ')}
        actions={
          canChange ? (
            <Button
              variant="outline"
              size="xl"
              onClick={() => {
                setDialog('correct');
              }}
            >
              {t('correct')}
            </Button>
          ) : undefined
        }
      />
      <div className="space-y-8">
        {/* The envelopes name the expense's own one, and those in the history. */}
        <LoadError queries={[accounts]} title={t('envelopes')} />
        <div className="flex flex-wrap items-center gap-3">
          <MoneyText
            amount={expense.amount}
            currency={currency}
            className={`text-[40px] leading-tight font-bold ${expense.isVoided ? 'line-through' : ''}`}
          />
          {expense.isVoided && <Badge variant="destructive">{t('voided')}</Badge>}
        </div>

        <section aria-labelledby="who-title" className="space-y-3">
          <h2 id="who-title" className="font-semibold">
            {t('who_pays')}
          </h2>
          <p className="text-sm">{sentence}</p>
          {expense.shares.length > 0 && totalMinor > 0 && (
            <>
              <div aria-hidden="true" className="bg-track flex h-3 overflow-hidden rounded-full">
                {expense.shares.map((s, i) => (
                  <span
                    key={s.personId}
                    className={cn(
                      'border-card h-full border-r last:border-r-0',
                      SHARE_FILLS[i % SHARE_FILLS.length],
                    )}
                    style={{ width: `${String((toMinor(s.amount) / totalMinor) * 100)}%` }}
                  />
                ))}
              </div>
              <ul className="space-y-1 text-sm">
                {expense.shares.map((s) => (
                  <li key={s.personId} className="flex justify-between gap-3">
                    <span>{s.personDisplayName}</span>
                    <MoneyText amount={s.amount} currency={currency} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="details-title">
          <h2 id="details-title" className="mb-2 font-semibold">
            {t('details')}
          </h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            {details.map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-2 text-xs font-semibold">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="history-title">
          <h2 id="history-title" className="mb-2 font-semibold">
            {t('history')}
          </h2>
          <ExpenseHistory
            history={expense.history ?? []}
            currency={currency}
            myPersonId={myPersonId}
          />
        </section>

        {canChange && (
          <section
            aria-labelledby="void-title"
            className="border-destructive/50 bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
          >
            <div className="min-w-0">
              <h2 id="void-title" className="font-semibold">
                {t('void_row_title')}
              </h2>
              <p className="text-text-2 text-sm">{t('void_description')}</p>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                setDialog('void');
              }}
            >
              {t('void')}
            </Button>
          </section>
        )}
      </div>

      {dialog === 'correct' && (
        <ExpenseFormDialog
          expense={expense}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {dialog === 'void' && (
        <VoidExpenseDialog
          expense={expense}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
    </PageContainer>
  );
}
