import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Badge,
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
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Scale, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { errorStatus } from '../api/client';
import {
  useBudgetQuery,
  useLatestExpensesQuery,
  useSettlementQuery,
  useSummaryQuery,
} from '../api/queries';
import { budgetQueryKeys } from '../api/queryKeys';
import { CopyLimitsOffer } from '../components/CopyLimitsOffer';
import { EnvelopeSpendingChart } from '../components/EnvelopeSpendingChart';
import { ExpenseFormDialog } from '../components/ExpenseFormDialog';
import { ExpenseRow } from '../components/ExpenseRow';
import { LimitDialog } from '../components/LimitDialog';
import { ScopeControl } from '../components/ScopeControl';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { useSpendingScope } from '../hooks/useSpendingScope';
import { useUrlState } from '../hooks/useUrlState';
import {
  currentMonth,
  daysLeft,
  FIRST_MONTH,
  formatMonth,
  monthEnd,
  shiftMonth,
} from '../lib/dates';
import {
  ENVELOPE_FILTERS,
  limitStatus,
  matchesLimitFilter,
  monthDelta,
  sumMinor,
} from '../lib/limits';
import { minorToDecimal } from '../lib/money';

import type { EnvelopeFilter } from '../lib/limits';

export default function BudgetPage() {
  const { t, i18n } = useTranslation('budget');
  const client = useQueryClient();
  const { money } = useFormat();
  const { level } = useBudgetAccess();
  const { household, myPersonId } = useHousehold();
  const budget = useBudgetQuery();
  const { params, set, month, monthParam } = useUrlState();
  const spending = useSpendingScope(params);
  const { scope, owner } = spending;
  const filter: EnvelopeFilter = ENVELOPE_FILTERS.find((f) => f === params.get('show')) ?? 'all';
  const [adding, setAdding] = useState(false);
  const [limitFor, setLimitFor] = useState<string | null>(null);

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
  const monthLabel = formatMonth(month, i18n.language);
  const listParams = new URLSearchParams();
  const linkedMonth = monthParam(month);
  if (linkedMonth) listParams.set('month', linkedMonth);
  // A child has no scope choice, so it stays out of the address.
  if (spending.adult && personal) listParams.set('scope', scope);
  if (owner) listParams.set('owner', owner);
  const reload = () => {
    setLimitFor(null);
    void client.invalidateQueries({ queryKey: budgetQueryKeys.all() });
  };
  const limitEnvelope = summary.data?.envelopes.find((e) => e.accountId === limitFor);
  const envelopeName = (id: string) =>
    summary.data?.envelopes.find((e) => e.accountId === id)?.name ?? '';

  const limited = summary.data?.envelopes.filter((e) => !e.isArchived && e.limit !== null) ?? [];
  const limitedSpent = sumMinor(limited.map((e) => e.spent));
  const limitedTotal = sumMinor(limited.map((e) => e.limit ?? '0'));
  const minor = (n: bigint) => money(minorToDecimal(Number(n)));
  const limitedStatus = limitStatus(
    minorToDecimal(Number(limitedSpent)),
    minorToDecimal(Number(limitedTotal)),
  );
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
            className="gap-2"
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
                  className="text-display block font-bold"
                />
                {delta !== null && (
                  <p className="text-text-2 text-meta flex flex-wrap items-center gap-2">
                    <StatusPill variant={delta > 0 ? 'over' : delta < 0 ? 'good' : 'neutral'}>
                      {new Intl.NumberFormat(i18n.language, {
                        style: 'percent',
                        signDisplay: 'exceptZero',
                      }).format(delta / 100)}
                    </StatusPill>
                    {t('vs_month', { month: formatMonth(previousMonth, i18n.language) })}
                  </p>
                )}
                <p className="text-text-2 text-meta">
                  {t('across_envelopes', { count: summary.data.envelopes.length })} ·{' '}
                  {t('expense_count', { count: Number(summary.data.expenseCount) })}
                </p>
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
              <LoadError queries={[settlement]} title={t('settlement_title')} />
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
              <h2 id="envelopes-title" className="text-section font-semibold">
                {t('envelopes')}
              </h2>
              <Link to="/budget/envelopes" className="text-primary text-sm underline">
                {t('manage_envelopes')}
              </Link>
            </div>
            {/* The spending chart shares this query key, so a disabled query can still hold an error. */}
            {hasPrevious && (
              <LoadError queries={[previous]} title={formatMonth(previousMonth, i18n.language)} />
            )}
            {previous.isSuccess && (
              <CopyLimitsOffer
                key={`${month}:${scope}:${owner ?? ''}`}
                month={month}
                scope={scope}
                owner={personal ? owner : null}
                envelopes={summary.data.envelopes}
                previousEnvelopes={previous.data.envelopes}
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
              <ul className="space-y-3">
                {shownEnvelopes.map((e) => {
                  const status = e.limit === null ? null : limitStatus(e.spent, e.limit);
                  return (
                    <li key={e.accountId} className="border-border space-y-2 rounded-xl border p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold break-words">
                            {e.name}
                            {e.isArchived && (
                              <Badge variant="outline" className="ml-2">
                                {t('archived')}
                              </Badge>
                            )}
                          </p>
                          <p className="text-text-2 text-sm">
                            {e.limit === null ? (
                              <>
                                <MoneyText amount={e.spent} /> · {t('no_limit')}
                              </>
                            ) : (
                              t('of_limit', { spent: money(e.spent), limit: money(e.limit) })
                            )}
                          </p>
                        </div>
                        {!e.isArchived && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t(
                              e.limit === null ? 'set_limit_named' : 'change_limit_named',
                              { name: e.name },
                            )}
                            onClick={() => {
                              setLimitFor(e.accountId);
                            }}
                          >
                            {t(e.limit === null ? 'set_limit' : 'change_limit')}
                          </Button>
                        )}
                      </div>
                      {status && (
                        <>
                          <LimitMeter
                            percent={status.percent}
                            over={status.isOver}
                            limitAt={status.limitAt}
                          />
                          <p
                            className={
                              status.isOver
                                ? 'text-destructive flex items-center gap-1 text-sm font-semibold'
                                : 'text-text-2 text-sm'
                            }
                          >
                            {status.isOver ? (
                              <>
                                <TriangleAlert className="size-4" aria-hidden="true" />
                                {t('over_short', { amount: minor(status.over) })}
                              </>
                            ) : (
                              t('left_short', { amount: minor(status.left) })
                            )}
                          </p>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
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
                    <span className="w-28 shrink-0">{t(`categories.${c.category}`)}</span>
                    <span className="min-w-0 flex-1">
                      <span aria-hidden="true" className="bg-track block h-2 rounded-full">
                        <span
                          className="bg-series-2 block h-full rounded-full"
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
                className="text-primary text-sm underline"
              >
                {t('all_expenses')}
              </Link>
            </div>
            {latest.isPending && !latest.isError && <Skeleton className="h-16 w-full" />}
            <LoadError queries={[latest]} title={t('latest')} />
            {!latest.isPending && !latest.isError && latestRows.length === 0 && (
              <p className="text-text-2 text-sm">{t('no_expenses_body')}</p>
            )}
            <ul>
              {latestRows.map((x) => (
                <li key={x.id}>
                  <ExpenseRow
                    expense={x}
                    envelopeName={envelopeName(x.accountId)}
                    myPersonId={myPersonId}
                  />
                </li>
              ))}
            </ul>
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
          onReload={reload}
        />
      )}
    </PageContainer>
  );
}
