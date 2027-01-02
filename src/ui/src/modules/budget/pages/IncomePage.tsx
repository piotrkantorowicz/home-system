import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Button,
  Checkbox,
  EmptyState,
  MoneyText,
  MonthStepper,
  PageContainer,
  PageHeader,
  Pagination,
  Skeleton,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { pageFromAddress, usePageInRange } from '@shared/hooks/usePageInRange';
import { Banknote, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useBudgetQuery, useIncomesQuery } from '../api/queries';
import { IncomeFormDialog } from '../components/IncomeFormDialog';
import { IncomeRow } from '../components/IncomeRow';
import { ScopeControl } from '../components/ScopeControl';
import { VoidIncomeDialog } from '../components/VoidIncomeDialog';
import { useSpendingScope } from '../hooks/useSpendingScope';
import { useUrlState } from '../hooks/useUrlState';
import { monthEnd, shiftMonth } from '../lib/dates';

import type { SavedIncome } from '../components/IncomeFormDialog';
import type { Income, IncomeFilters } from '../types';

const PAGE_SIZES = [10, 25, 50, 100];

type Open = { kind: 'add' } | { kind: 'correct' | 'void'; income: Income };

export default function IncomePage() {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const { myPersonId } = useHousehold();
  const budget = useBudgetQuery();
  const { params, set, month, monthParam } = useUrlState();
  const spending = useSpendingScope(params);
  const { adult, scope, owner } = spending;
  const [open, setOpen] = useState<Open | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const page = pageFromAddress(params.get('page'));
  const pageSize = PAGE_SIZES.find((s) => String(s) === params.get('pageSize')) ?? 25;
  const includeVoided = params.get('voided') === '1';
  const allMonths = params.get('months') === 'all';
  const filters: IncomeFilters = {
    scope,
    ...(owner ? { ownerPersonId: owner } : {}),
    ...(allMonths ? {} : { from: `${month}-01`, to: monthEnd(month) }),
    ...(includeVoided ? { includeVoided: true } : {}),
    page,
    pageSize,
  };
  const query = useIncomesQuery(filters);
  const currency = budget.data?.currency ?? '';
  const pastEnd = usePageInRange({
    page,
    pageSize,
    data: loadFailed(query) ? undefined : query.data,
    isFetching: query.isFetching,
    isPlaceholderData: query.isPlaceholderData,
    goToPage: (last) => {
      set({ page: last === 1 ? null : String(last) });
    },
  });
  // Changing what is listed starts again from the first page.
  const filterBy = (values: Record<string, string | null>) => {
    set({ ...values, page: null });
  };
  const close = () => {
    setOpen(null);
  };
  /** Shows the list that has the new income: a private one would be missing from the shared list. */
  const showSaved = (saved: SavedIncome) => {
    const personal = saved.visibility === 'Personal';
    filterBy({
      month: monthParam(saved.receivedOn.slice(0, 7)),
      // A child has no scope choice, so it stays out of the address.
      scope: adult && personal ? 'personal' : null,
      owner: personal && saved.ownerPersonId !== myPersonId ? saved.ownerPersonId : null,
    });
  };
  const items = query.data?.items ?? [];
  const voiding = open?.kind === 'void' ? open.income : null;

  return (
    <PageContainer>
      <PageHeader
        title={t('income')}
        subtitle={currency ? t('income_subtitle', { currency }) : undefined}
        actions={
          <Button
            size="xl"
            onClick={() => {
              setOpen({ kind: 'add' });
            }}
          >
            <Plus className="size-4" />
            {t('add_income')}
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        {!allMonths && (
          <MonthStepper
            label={fmt.month(month)}
            groupLabel={t('month')}
            previousLabel={t('previous_month')}
            nextLabel={t('next_month')}
            onPrevious={() => {
              filterBy({ month: monthParam(shiftMonth(month, -1)) });
            }}
            onNext={() => {
              filterBy({ month: monthParam(shiftMonth(month, 1)) });
            }}
          />
        )}
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Checkbox
            checked={allMonths}
            onChange={(event) => {
              filterBy({ months: event.target.checked ? 'all' : null });
            }}
          />
          {t('all_months')}
        </label>
        <ScopeControl spending={spending} of="income" onChange={filterBy} />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Checkbox
            checked={includeVoided}
            onChange={(event) => {
              filterBy({ voided: event.target.checked ? '1' : null });
            }}
          />
          {t('show_voided_income')}
        </label>
      </div>

      <section aria-labelledby="income-list-title" className="space-y-2">
        {/* Here while the list loads too: it takes the focus when a row goes away. */}
        <h2
          ref={listHeading}
          tabIndex={-1}
          id="income-list-title"
          className="text-section flex flex-wrap items-baseline justify-between gap-2 font-semibold"
        >
          <span>{allMonths ? t('all_months') : fmt.month(month)}</span>
          {query.isSuccess && !pastEnd && (
            <MoneyText amount={query.data.totalAmount} currency={currency} />
          )}
        </h2>
        {((query.isPending && !loadFailed(query)) || pastEnd) && (
          <div role="status" className="space-y-2">
            <span className="sr-only">{t('loading')}</span>
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        <LoadError queries={[query]} />
        {query.isSuccess &&
          !pastEnd &&
          (items.length === 0 ? (
            <EmptyState
              icon={Banknote}
              title={t('no_income_title')}
              description={t('no_income_body')}
            />
          ) : (
            <>
              <ul className="bg-card divide-border divide-y rounded-lg border">
                {items.map((income) => (
                  <IncomeRow
                    key={income.id}
                    income={income}
                    onCorrect={() => {
                      setOpen({ kind: 'correct', income });
                    }}
                    onVoid={() => {
                      setOpen({ kind: 'void', income });
                    }}
                  />
                ))}
              </ul>
              <Pagination
                page={Number(query.data.page)}
                pageSize={Number(query.data.pageSize)}
                totalCount={Number(query.data.totalCount)}
                onPageChange={(next) => {
                  set({ page: next === 1 ? null : String(next) });
                }}
                onPageSizeChange={(size) => {
                  filterBy({ pageSize: size === 25 ? null : String(size) });
                }}
              />
            </>
          ))}
      </section>

      {open && open.kind !== 'void' && (
        <IncomeFormDialog
          {...(open.kind === 'correct' ? { income: open.income } : {})}
          currency={currency}
          owner={owner}
          fallbackFocus={listHeading}
          onSaved={open.kind === 'add' ? showSaved : () => undefined}
          onClose={close}
        />
      )}
      {voiding && (
        <VoidIncomeDialog
          income={voiding}
          currency={currency}
          fallbackFocus={listHeading}
          onClose={close}
        />
      )}
    </PageContainer>
  );
}
