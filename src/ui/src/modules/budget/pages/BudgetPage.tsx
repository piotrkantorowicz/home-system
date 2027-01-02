import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Banner,
  Button,
  Card,
  CardContent,
  LimitMeter,
  MoneyText,
  MonthStepper,
  PageContainer,
  PageHeader,
  Skeleton,
  StatusPill,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { Plus, Scale } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { errorStatus } from '../api/client';
import {
  useBudgetQuery,
  useLatestExpensesQuery,
  useSettlementQuery,
  useSummaryQuery,
} from '../api/queries';
import { CopyLimitsOffer } from '../components/CopyLimitsOffer';
import { EnvelopeSpendingChart } from '../components/EnvelopeSpendingChart';
import { ExpenseFormDialog } from '../components/ExpenseFormDialog';
import { ExpenseRow } from '../components/ExpenseRow';
import { LimitDialog } from '../components/LimitDialog';
import { OverviewEnvelopes } from '../components/OverviewEnvelopes';
import { ScopeControl } from '../components/ScopeControl';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { useCategories } from '../hooks/useCategories';
import { useSpendingScope } from '../hooks/useSpendingScope';
import { useUrlState } from '../hooks/useUrlState';
import { categoryColour } from '../lib/categories';
import { currentMonth, daysLeft, FIRST_MONTH, monthEnd, shiftMonth } from '../lib/dates';
import {
  ENVELOPE_FILTERS,
  limitStatus,
  matchesLimitFilter,
  monthDelta,
  orderEnvelopes,
  sumMinor,
} from '../lib/limits';
import { minorToDecimal } from '../lib/money';

import type { EnvelopeFilter } from '../lib/limits';

export default function BudgetPage() {
  const { t, i18n } = useTranslation('budget');
  const fmt = useFormat();
  const { money } = fmt;
  const { level } = useBudgetAccess();
  const { household, myPersonId } = useHousehold();
  const budget = useBudgetQuery();
  const { params, set, month, monthParam } = useUrlState();
  const spending = useSpendingScope(params);
  const { scope, owner } = spending;
  const filter: EnvelopeFilter = ENVELOPE_FILTERS.find((f) => f === params.get('show')) ?? 'all';
  const [adding, setAdding] = useState(false);
  const [limitFor, setLimitFor] = useState<string | null>(null);
  const [emptyOpen, setEmptyOpen] = useState(false);
  const emptyToggle = useRef<HTMLButtonElement>(null);
  const envelopesHeading = useRef<HTMLHeadingElement>(null);

  const summary = useSummaryQuery(month, scope, scope === 'personal' ? owner : null);
  const personal = scope === 'personal';
  const previousMonth = shiftMonth(month, -1);
  const hasPrevious = previousMonth >= FIRST_MONTH;
  const previous = useSummaryQuery(previousMonth, scope, personal ? owner : null, hasPrevious);
  // Settle up is household-wide: never in "Just mine", never for children.
  const showSettle = level === 'adult' && !personal;
  const settlement = useSettlementQuery(showSettle);
  const latest = useLatestExpensesQuery(
    summary.data?.envelopes.map((e) => e.accountId) ?? [],
    { from: `${month}-01`, to: monthEnd(month) },
    5,
    summary.isSuccess,
  );
  const latestRows = latest.isError ? [] : latest.items;
  const currency = summary.data?.currency ?? budget.data?.currency ?? '';
  const monthLabel = fmt.month(month);
  const listParams = new URLSearchParams();
  const linkedMonth = monthParam(month);
  if (linkedMonth) listParams.set('month', linkedMonth);
  // A child has no scope choice, so it stays out of the address.
  if (spending.adult && personal) listParams.set('scope', scope);
  if (owner) listParams.set('owner', owner);
  const limitEnvelope = summary.data?.envelopes.find((e) => e.accountId === limitFor);
  const envelopeName = (id: string) =>
    summary.data?.envelopes.find((e) => e.accountId === id)?.name ?? '';

  const limited = summary.data?.envelopes.filter((e) => !e.isArchived && e.limit !== null) ?? [];
  const limitedSpent = sumMinor(limited.map((e) => e.spent));
  const limitedTotal = sumMinor(limited.map((e) => e.limit ?? '0'));
  const minor = (n: bigint) => money(minorToDecimal(Number(n)));
  // Without a limit there is nothing to sum up: "0.00 of 0.00, 0.00 left" would read as one.
  const limitedStatus =
    limited.length > 0
      ? limitStatus(minorToDecimal(Number(limitedSpent)), minorToDecimal(Number(limitedTotal)))
      : null;
  const budgetCategories = useCategories();
  const categories = (summary.data?.categories ?? []).toSorted((a, b) => {
    const diff = sumMinor([b.spent]) - sumMinor([a.spent]);
    return diff > 0n ? 1 : diff < 0n ? -1 : 0;
  });
  const topCategory = sumMinor([categories[0]?.spent ?? '0']);
  // A month that has not started has nothing to compare: it would read as a 100% saving.
  const delta =
    month <= currentMonth() && summary.data && previous.data
      ? monthDelta(summary.data.totalSpent, previous.data.totalSpent)
      : null;
  const remainingDays = daysLeft(month);
  const shownEnvelopes = summary.data?.envelopes.filter((e) => matchesLimitFilter(e, filter)) ?? [];
  const { listed, empty } = orderEnvelopes(shownEnvelopes, i18n.language);
  const transfers =
    showSettle && settlement.data && !settlement.data.isSettled ? settlement.data.suggestions : [];
  const owes = transfers.find((s) => s.fromPersonId === myPersonId);
  const owed = owes ? undefined : transfers.find((s) => s.toPersonId === myPersonId);
  const settleLine = owes
    ? t('settle_owe', { name: owes.toDisplayName, amount: money(owes.amount) })
    : owed
      ? t('settle_owed', { name: owed.fromDisplayName, amount: money(owed.amount) })
      : null;

  return (
    <PageContainer>
      <PageHeader
        title={t('overview_nav')}
        subtitle={
          household?.name
            ? t('overview_subtitle', { household: household.name, currency })
            : t('overview_subtitle_plain', { currency })
        }
        actions={
          <Button
            size="xl"
            onClick={() => {
              setAdding(true);
            }}
          >
            <Plus className="size-4" />
            {t('add_expense')}
          </Button>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <MonthStepper
          label={monthLabel}
          groupLabel={t('month')}
          previousLabel={t('previous_month')}
          nextLabel={t('next_month')}
          onPrevious={() => {
            set({ month: monthParam(shiftMonth(month, -1)) });
          }}
          onNext={() => {
            set({ month: monthParam(shiftMonth(month, 1)) });
          }}
        />
        <ScopeControl spending={spending} onChange={set} />
      </div>

      {summary.isPending && !loadFailed(summary) && (
        <div role="status" className="space-y-3">
          <span className="sr-only">{t('loading')}</span>
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {errorStatus(summary.error) === 403 ? (
        <Banner variant="error">{t('unavailable_body')}</Banner>
      ) : (
        <LoadError queries={[summary]} />
      )}

      {summary.isSuccess && (
        <div className="space-y-6">
          <Card>
            <CardContent className="space-y-4 pt-6">
              <div>
                <h2 className="text-muted-foreground text-label font-semibold uppercase">
                  {t('spent_this_month')}
                </h2>
                <MoneyText
                  amount={summary.data.totalSpent}
                  currency={currency}
                  className="text-title sm:text-display block font-bold"
                />
                {delta !== null && (
                  <p className="text-text-2 text-meta flex flex-wrap items-center gap-2">
                    <StatusPill variant={delta > 0 ? 'over' : delta < 0 ? 'good' : 'neutral'}>
                      {fmt.signed(delta, fmt.number)}%
                    </StatusPill>
                    {t('vs_month', { month: fmt.month(previousMonth) })}
                  </p>
                )}
                <p className="text-text-2 text-meta">
                  {t('across_envelopes', { count: summary.data.envelopes.length })} ·{' '}
                  {t('expense_count', { count: Number(summary.data.expenseCount) })}
                </p>
              </div>
              <div className="border-border flex flex-wrap items-end gap-x-8 gap-y-2 border-t pt-4">
                <dl className="flex flex-wrap gap-x-8 gap-y-2">
                  <div>
                    <dt className="text-muted-foreground text-label font-semibold">
                      {t('income')}
                    </dt>
                    <dd className="text-section font-semibold">
                      <MoneyText amount={summary.data.income} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-label font-semibold">
                      {t('income_minus_spending')}
                    </dt>
                    <dd className="text-section font-semibold">
                      <MoneyText amount={summary.data.difference} />
                    </dd>
                  </div>
                </dl>
                <Link
                  to={{ pathname: '/budget/income', search: listParams.toString() }}
                  className="text-primary touch-target relative text-sm underline"
                >
                  {t('all_income')}
                </Link>
              </div>
              {limitedStatus && (
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-body">
                      {t('limits_summary')}:{' '}
                      {t('of_limit', { spent: minor(limitedSpent), limit: minor(limitedTotal) })}
                    </p>
                    <p className="flex flex-wrap items-center gap-2">
                      <StatusPill variant={limitedStatus.isOver ? 'over' : 'good'}>
                        {limitedStatus.isOver
                          ? t('over_short', { amount: minor(limitedStatus.over) })
                          : t('left_short', { amount: minor(limitedStatus.left) })}
                      </StatusPill>
                      {remainingDays !== null && (
                        <span className="text-text-2 text-meta">
                          {t('days_left', { count: remainingDays })}
                        </span>
                      )}
                    </p>
                  </div>
                  <LimitMeter
                    percent={limitedStatus.percent}
                    over={limitedStatus.isOver}
                    limitAt={limitedStatus.limitAt}
                  />
                </div>
              )}
              <LoadError queries={[settlement]} title={t('settlement_nav')} />
              {settleLine && (
                <Link
                  to="/budget/settlement"
                  className="border-border hover:bg-accent focus-visible:ring-ring flex items-center justify-between gap-3 rounded-lg border p-3 focus-visible:ring-2 focus-visible:outline-none"
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <Scale className="size-4" aria-hidden="true" />
                    {settleLine}
                  </span>
                  <span className="text-primary text-sm">{t('record_payment_link')} ›</span>
                </Link>
              )}
            </CardContent>
          </Card>

          <section aria-labelledby="envelopes-title" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2
                ref={envelopesHeading}
                tabIndex={-1}
                id="envelopes-title"
                className="text-section font-semibold"
              >
                {t('envelopes')}
              </h2>
              <Link
                to="/budget/envelopes"
                className="text-primary touch-target relative text-sm underline"
              >
                {t('manage_envelopes')}
              </Link>
            </div>
            {/* The spending chart shares this query key, so a disabled query can still hold an error. */}
            {hasPrevious && <LoadError queries={[previous]} title={fmt.month(previousMonth)} />}
            {previous.isSuccess && (
              <CopyLimitsOffer
                key={`${month}:${scope}:${owner ?? ''}`}
                personId={myPersonId}
                householdId={household?.id ?? null}
                month={month}
                scope={scope}
                owner={personal ? owner : null}
                envelopes={summary.data.envelopes}
                previousEnvelopes={previous.data.envelopes}
                onHide={() => envelopesHeading.current?.focus()}
              />
            )}
            {summary.data.envelopes.length > 0 && (
              <div role="group" aria-label={t('envelope_filter')} className="flex flex-wrap gap-2">
                {ENVELOPE_FILTERS.map((f) => (
                  <Button
                    key={f}
                    size="chip"
                    variant="outline"
                    aria-pressed={filter === f}
                    onClick={() => {
                      set({ show: f === 'all' ? null : f });
                    }}
                  >
                    {t(`envelope_filters.${f}`)}
                  </Button>
                ))}
              </div>
            )}
            {shownEnvelopes.length === 0 ? (
              <p className="text-text-2 text-sm">
                {t(
                  summary.data.envelopes.length === 0 || filter === 'all'
                    ? 'no_envelopes_in_scope'
                    : `envelope_filter_empty.${filter}`,
                )}
              </p>
            ) : (
              <>
                {listed.length === 0 && (
                  <p className="text-text-2 text-sm">{t('all_envelopes_empty')}</p>
                )}
                <OverviewEnvelopes
                  listed={listed}
                  empty={empty}
                  emptyOpen={emptyOpen}
                  toggleRef={emptyToggle}
                  onToggleEmpty={() => {
                    setEmptyOpen(!emptyOpen);
                  }}
                  onLimit={setLimitFor}
                />
              </>
            )}
          </section>

          {summary.data.categories.length > 0 && (
            <section aria-labelledby="categories-title" className="space-y-2">
              <h2 id="categories-title" className="text-section font-semibold">
                {t('by_category')}
              </h2>
              <ul className="space-y-2 text-sm">
                {categories.map((c) => (
                  <li key={c.category} className="flex items-center gap-3">
                    <span className="w-28 shrink-0 break-words">
                      {budgetCategories.name(c.category)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span aria-hidden="true" className="bg-track block h-2 rounded-full">
                        <span
                          className={cn(
                            'block h-full rounded-full',
                            categoryColour(budgetCategories.find(c.category)?.colour).fill,
                          )}
                          style={{
                            width: `${String(topCategory === 0n ? 0 : Number((sumMinor([c.spent]) * 100n) / topCategory))}%`,
                          }}
                        />
                      </span>
                    </span>
                    <MoneyText amount={c.spent} className="w-24 shrink-0 text-right" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="recent-title" className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h2 id="recent-title" className="text-section font-semibold">
                {t('latest')}
              </h2>
              <Link
                to={{
                  pathname: '/budget/expenses',
                  // The list opens on the same month and scope, so its totals match these.
                  search: listParams.toString(),
                }}
                className="text-primary touch-target relative text-sm underline"
              >
                {t('all_expenses')}
              </Link>
            </div>
            {latest.isPending && !latest.isError && <Skeleton className="h-16 w-full" />}
            <LoadError queries={[latest]} title={t('latest')} />
            {!latest.isPending && !latest.isError && latestRows.length === 0 && (
              <p className="text-text-2 text-sm">{t('no_expenses_body')}</p>
            )}
            {latestRows.length > 0 && (
              <ul className="bg-card divide-border divide-y rounded-lg border">
                {latestRows.map((x) => (
                  <li key={x.id} className="first:rounded-t-lg last:rounded-b-lg">
                    <ExpenseRow
                      expense={x}
                      envelopeName={envelopeName(x.accountId)}
                      myPersonId={myPersonId}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <EnvelopeSpendingChart month={month} scope={scope} owner={personal ? owner : null} />
        </div>
      )}

      {adding && (
        <ExpenseFormDialog
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
      {limitEnvelope && (
        <LimitDialog
          accountId={limitEnvelope.accountId}
          accountName={limitEnvelope.name}
          month={month}
          currency={currency}
          limit={
            limitEnvelope.limit === null || limitEnvelope.limitRevision === null
              ? null
              : { amount: limitEnvelope.limit, revision: Number(limitEnvelope.limitRevision) }
          }
          onClose={() => {
            setLimitFor(null);
          }}
          fallbackFocus={emptyToggle}
        />
      )}
    </PageContainer>
  );
}
