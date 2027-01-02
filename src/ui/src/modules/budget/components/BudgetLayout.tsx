import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { EmptyState, MonthStepper, PageContainer, PageHeader } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { Lock, Wallet } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router-dom';

import { errorStatus } from '../api/client';
import { useBudgetQuery } from '../api/queries';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { useUrlState } from '../hooks/useUrlState';
import { shiftMonth } from '../lib/dates';

import { BudgetCacheBoundary } from './BudgetCacheBoundary';
import { BudgetSetup } from './BudgetSetup';

/** The titles of the pages, by the address segment after `/budget`; the overview has none. */
const TITLES: Record<string, string> = {
  expenses: 'expenses',
  income: 'income',
  envelopes: 'envelopes',
  categories: 'categories_title',
  settlement: 'settlement_nav',
  import: 'import_title',
};

interface BudgetPageHeaderProps {
  /** Leaves out the month switch: it has no use without a budget, and while loading a click on it is lost. */
  titleOnly?: boolean;
}

/** The page's own title and month switch, for as long as the gate stands in for the page. */
function BudgetPageHeader({ titleOnly = false }: BudgetPageHeaderProps) {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const [, , section = '', id] = useLocation().pathname.split('/');
  const { set, month, monthParam } = useUrlState();
  const hasMonth = !titleOnly && !id && ['', 'expenses', 'income'].includes(section);
  const go = (months: number) => {
    set({ month: monthParam(shiftMonth(month, months)), page: null });
  };

  return (
    <>
      <PageHeader title={t(TITLES[section] ?? 'overview_nav')} />
      {hasMonth && (
        <div className="mb-6">
          <MonthStepper
            label={fmt.month(month)}
            groupLabel={t('month')}
            previousLabel={t('previous_month')}
            nextLabel={t('next_month')}
            onPrevious={() => {
              go(-1);
            }}
            onNext={() => {
              go(1);
            }}
          />
        </div>
      )}
    </>
  );
}

/**
 * Gate for every Budget screen. Loading, setup-required, forbidden and load failure are distinct
 * states; nothing else renders — and no cached rows — until the server has said yes.
 */
function BudgetGate() {
  const state = useBudgetGateState();
  return state === null ? <Outlet /> : <PageContainer>{state}</PageContainer>;
}

/** The screen to show instead of the page, or null once the server has said yes. */
function useBudgetGateState() {
  const { t } = useTranslation('budget');
  const { level } = useBudgetAccess();
  const query = useBudgetQuery(level !== 'none');
  const { refetch } = useHousehold();
  // "No budget" is also the answer to somebody removed from the household while the app was open.
  const noBudget = query.data === null;
  useEffect(() => {
    if (noBudget) refetch();
  }, [noBudget, refetch]);

  if (level === 'none' || errorStatus(query.error) === 403)
    return (
      <EmptyState icon={Lock} title={t('unavailable_title')} description={t('unavailable_body')} />
    );
  // The header stays put while Retry loads.
  if (loadFailed(query))
    return (
      <>
        <BudgetPageHeader />
        <LoadError queries={[query]} />
      </>
    );
  if (query.isPending)
    return (
      <>
        <BudgetPageHeader titleOnly />
        <p role="status">{t('loading')}</p>
      </>
    );
  if (query.data === null)
    return (
      <>
        <BudgetPageHeader titleOnly />
        {level === 'adult' ? (
          <section aria-labelledby="setup-title" className="space-y-4">
            <h2 id="setup-title" className="text-xl font-semibold">
              {t('setup_title')}
            </h2>
            <BudgetSetup />
          </section>
        ) : (
          <EmptyState
            icon={Wallet}
            title={t('ask_adult_title')}
            description={t('ask_adult_body')}
          />
        )}
      </>
    );

  return null;
}

export function BudgetLayout() {
  return (
    <BudgetCacheBoundary>
      <BudgetGate />
    </BudgetCacheBoundary>
  );
}
