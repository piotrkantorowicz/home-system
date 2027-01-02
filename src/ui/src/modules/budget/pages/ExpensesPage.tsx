import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Button,
  Checkbox,
  EmptyState,
  Input,
  MoneyText,
  MonthStepper,
  PageContainer,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { pageFromAddress, usePageInRange } from '@shared/hooks/usePageInRange';
import { FileUp, Plus, Receipt, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useAccountsQuery, useBudgetQuery, useExpensesQuery } from '../api/queries';
import { ExpenseFormDialog } from '../components/ExpenseFormDialog';
import { ExpenseRow } from '../components/ExpenseRow';
import { ScopeControl } from '../components/ScopeControl';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { useCategories } from '../hooks/useCategories';
import { useSpendingScope } from '../hooks/useSpendingScope';
import { useUrlState } from '../hooks/useUrlState';
import { isBuiltIn } from '../lib/categories';
import { monthEnd, shiftDays, shiftMonth, todayLocal } from '../lib/dates';

import type { Expense, ExpenseFilters } from '../types';

const PAGE_SIZES = [10, 25, 50, 100];
const CATEGORY_CODE = /^[0-9a-f]{32}$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ExpensesPage() {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const { dayShort } = fmt;
  const { myPersonId } = useHousehold();
  const { level } = useBudgetAccess();
  const budget = useBudgetQuery();
  const accounts = useAccountsQuery();
  const { params, set, month, monthParam } = useUrlState();
  const spending = useSpendingScope(params);
  const { scope, owner } = spending;
  // `?add=1` opens the form: the phone tab bar's raised "Add expense" button links here.
  const adding = params.get('add') === '1';
  const setAdding = (open: boolean) => {
    set({ add: open ? '1' : null });
  };
  const page = pageFromAddress(params.get('page'));
  const pageSize = PAGE_SIZES.find((s) => String(s) === params.get('pageSize')) ?? 25;
  const categories = useCategories();
  const rawCategory = params.get('category') ?? '';
  // While the list is not there, a well-formed code is asked for as it is.
  const knownCategory = categories.query.data
    ? categories.find(rawCategory) !== undefined
    : isBuiltIn(rawCategory) || CATEGORY_CODE.test(rawCategory);
  const category = knownCategory ? rawCategory : '';
  const rawAccount = params.get('envelope') ?? '';
  // Only envelopes of the chosen scope can be picked; anything else in the address is ignored.
  const envelopes = accounts.data?.filter((a) =>
    scope === 'shared'
      ? a.visibility === 'Household'
      : a.visibility === 'Personal' && a.ownerPersonId === (owner ?? myPersonId),
  );
  const known = envelopes ? envelopes.some((a) => a.id === rawAccount) : GUID.test(rawAccount);
  const accountId = known ? rawAccount : '';
  const includeVoided = params.get('voided') === '1';
  const allMonths = params.get('months') === 'all';
  const searchText = params.get('search') ?? '';
  const [search, setSearch] = useState(searchText.trim());
  const searchBox = useRef<HTMLInputElement>(null);

  // Typing is applied to the query after a short pause so each keystroke is not a request.
  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(searchText.trim());
    }, 300);
    return () => {
      clearTimeout(id);
    };
  }, [searchText]);

  const filters: ExpenseFilters = {
    page,
    pageSize,
    ...(allMonths ? {} : { from: `${month}-01`, to: monthEnd(month) }),
    scope,
    ...(owner ? { ownerPersonId: owner } : {}),
    ...(category ? { categories: [category] } : {}),
    ...(accountId ? { accountId } : {}),
    ...(search ? { search } : {}),
    ...(includeVoided ? { includeVoided: true } : {}),
  };
  const query = useExpensesQuery(filters);
  const currency = budget.data?.currency ?? '';
  const accountName = (id: string) => accounts.data?.find((a) => a.id === id)?.name ?? '';
  // Voiding the last row of the last page leaves a page past the end too.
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
  const filtered = category !== '' || accountId !== '' || search !== '' || includeVoided;
  // Changing what is listed starts again from the first page.
  const filterBy = (values: Record<string, string | null>) => {
    set({ ...values, page: null });
  };
  const canClear =
    category !== '' || accountId !== '' || searchText !== '' || includeVoided || allMonths;

  const today = todayLocal();
  const dayLabel = (date: string) => {
    if (date === today) return t('day_today', { day: dayShort(date) });
    if (date === shiftDays(today, -1)) return t('day_yesterday', { day: dayShort(date) });
    // Across months the year can be another one.
    return date.slice(0, 4) === today.slice(0, 4)
      ? dayShort(date)
      : `${dayShort(date)} ${date.slice(0, 4)}`;
  };
  // Server totals cover the whole day across every page, so a day split by paging stays correct.
  const dayTotals = new Map(query.data?.dailyTotals.map((d) => [d.date, d.total]));
  const groups: { date: string; items: Expense[] }[] = [];
  for (const e of query.data?.items ?? []) {
    const last = groups.at(-1);
    if (last?.date === e.occurredOn) last.items.push(e);
    else groups.push({ date: e.occurredOn, items: [e] });
  }

  return (
    <PageContainer>
      <PageHeader
        title={t('expenses')}
        subtitle={currency ? t('overview_subtitle_plain', { currency }) : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            {level === 'adult' && (
              <Button variant="outline" size="xl" asChild>
                <Link to="/budget/import">
                  <FileUp className="size-4" />
                  {t('import_statement')}
                </Link>
              </Button>
            )}
            <Button
              size="xl"
              onClick={() => {
                setAdding(true);
              }}
            >
              <Plus className="size-4" />
              {t('add_expense')}
            </Button>
          </div>
        }
      />

      <form
        className="mb-4 flex flex-wrap items-center gap-3"
        aria-label={t('filters')}
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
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
        <ScopeControl
          spending={spending}
          onChange={(values) => {
            // The envelope belongs to the scope being left.
            filterBy({ ...values, envelope: null });
          }}
        />
        <Input
          ref={searchBox}
          type="search"
          aria-label={t('search_expenses')}
          placeholder={t('search_expenses')}
          className="w-full sm:w-64"
          value={searchText}
          onChange={(event) => {
            filterBy({ search: event.target.value });
          }}
        />
        <Select
          aria-label={t('envelope')}
          className="w-auto"
          value={accountId}
          onChange={(event) => {
            filterBy({ envelope: event.target.value });
          }}
        >
          <option value="">{t('all_envelopes')}</option>
          {envelopes?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t('category')}
          className="w-auto"
          value={category}
          onChange={(event) => {
            filterBy({ category: event.target.value });
          }}
        >
          <option value="">{t('all_categories')}</option>
          {categories.active.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
          {categories.archived.length > 0 && (
            <optgroup label={t('archived')}>
              {categories.archived.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
        {canClear && (
          <Button
            type="button"
            variant="ghost"
            className="gap-1"
            onClick={() => {
              filterBy({
                search: null,
                envelope: null,
                category: null,
                voided: null,
                months: null,
              });
              // The button is gone with the filters, so the focus needs another place.
              searchBox.current?.focus();
            }}
          >
            <X className="size-4" aria-hidden="true" />
            {t('clear_filters')}
          </Button>
        )}
      </form>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-text-2 text-meta">
          {query.isSuccess && (
            <>
              {t('expense_count', { count: Number(query.data.activeCount) })} ·{' '}
              <MoneyText amount={query.data.totalAmount} /> {t('totals_total')}
              {/* Under a category filter there is none: a share belongs to the whole expense. */}
              {query.data.yourShareAmount !== null && (
                <>
                  {' '}
                  · {t('totals_share')} <MoneyText amount={query.data.yourShareAmount} />
                </>
              )}
            </>
          )}
        </p>
        <label className="flex min-h-11 items-center gap-2 text-sm md:min-h-0">
          <Checkbox
            checked={includeVoided}
            onChange={(event) => {
              filterBy({ voided: event.target.checked ? '1' : null });
            }}
          />
          {t('show_voided')}
        </label>
      </div>

      {((query.isPending && !loadFailed(query)) || pastEnd) && (
        <div role="status" className="space-y-2">
          <span className="sr-only">{t('loading')}</span>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
      {/* The envelopes name each row and fill the filter. */}
      <LoadError
        queries={[query, accounts]}
        {...(loadFailed(query) ? {} : { title: t('envelopes') })}
      />
      {query.isSuccess && !pastEnd && query.data.items.length === 0 && (
        <EmptyState
          icon={Receipt}
          title={t(filtered ? 'no_expenses_filtered_title' : 'no_expenses_title')}
          description={t(filtered ? 'no_expenses_filtered_body' : 'no_expenses_body')}
          action={
            search !== '' && !allMonths
              ? {
                  label: t('search_all_months'),
                  onClick: () => {
                    filterBy({ months: 'all' });
                    searchBox.current?.focus();
                  },
                }
              : undefined
          }
        />
      )}
      {query.isSuccess && !pastEnd && query.data.items.length > 0 && (
        <>
          <div className="space-y-4">
            {groups.map((g) => (
              <section key={g.date} aria-label={dayLabel(g.date)}>
                <div className="text-text-2 text-meta mb-1 flex items-center justify-between gap-3 px-4 font-semibold">
                  <h2 className="text-meta font-semibold">{dayLabel(g.date)}</h2>
                  {dayTotals.has(g.date) && <MoneyText amount={dayTotals.get(g.date)} />}
                </div>
                <ul className="bg-card divide-border divide-y rounded-lg border">
                  {g.items.map((e) => (
                    <li key={e.id} className="first:rounded-t-lg last:rounded-b-lg">
                      <ExpenseRow
                        expense={e}
                        envelopeName={accountName(e.accountId)}
                        myPersonId={myPersonId}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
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
      )}

      {adding && (
        <ExpenseFormDialog
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </PageContainer>
  );
}
