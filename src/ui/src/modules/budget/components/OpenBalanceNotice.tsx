import { MoneyText } from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import { useBudgetQuery, useSettlementQuery } from '../api/queries';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { minorToDecimal, toMinor } from '../lib/money';

import { BudgetCacheBoundary } from './BudgetCacheBoundary';

import type { DepartureNoticeProps } from '@shared/lib/module-registry';

/**
 * The open settlement balance of somebody who is about to leave the household. It only informs:
 * the settlement keeps people who left, so the debt can still be settled.
 */
export function OpenBalanceNotice(props: DepartureNoticeProps) {
  // Shown outside Budget, so the rows it loads are dropped again when the dialog closes.
  return (
    <BudgetCacheBoundary>
      <Balance {...props} />
    </BudgetCacheBoundary>
  );
}

function Balance({ personId, name, isSelf }: DepartureNoticeProps) {
  const { t } = useTranslation('budget');
  // Only an owner or an adult may see the settlement.
  const adult = useBudgetAccess().level === 'adult';
  const budget = useBudgetQuery(adult);
  const settlement = useSettlementQuery(adult && !!budget.data);

  if (!adult || budget.isError || settlement.isError)
    return <p className="text-text-2 text-sm">{t('departure.unknown')}</p>;
  // Budget was never set up, so there is nothing to settle.
  if (budget.data === null) return null;
  if (!settlement.data)
    return (
      <p role="status" className="text-text-2 text-sm">
        {t('departure.checking')}
      </p>
    );

  const net = toMinor(settlement.data.balances.find((b) => b.personId === personId)?.net ?? '0');
  if (net === 0) return null;
  const direction = net < 0 ? 'owes' : 'owed';
  return (
    <p role="status" className="bg-warning-soft rounded-lg p-3 text-sm">
      {t(isSelf ? `departure.you_${direction}` : `departure.${direction}`, { name })}{' '}
      <MoneyText
        className="font-semibold"
        amount={minorToDecimal(Math.abs(net))}
        currency={settlement.data.currency}
      />
      . {t('departure.stays')}
    </p>
  );
}
