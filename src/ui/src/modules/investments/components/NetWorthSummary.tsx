import { Banner, MoneyText, StatusPill } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { toMinor } from '../lib/money';
import { changeOverRange } from '../lib/netWorth';

import { Gain } from './Gain';

import type { HistoryPoint, HistoryRange } from '../lib/netWorth';
import type { NetWorth } from '../types';

export interface NetWorthSummaryProps {
  netWorth: NetWorth;
  history: readonly HistoryPoint[] | undefined;
  range: HistoryRange;
}

/** The total, its change over the chosen range, and a warning naming wallets left out for lack of a rate. */
export function NetWorthSummary({ netWorth, history, range }: NetWorthSummaryProps) {
  const { t } = useTranslation('investments');
  const { money, number, signed } = useFormat();
  const change = history ? changeOverRange(history, range, netWorth.asOf, netWorth.total) : null;
  const missing = netWorth.wallets.filter((w) => w.rateMissing).map((w) => w.name);
  const delta = change ? toMinor(change.amount) : 0;
  // Which wallets the gain leaves out, and why. A missing rate is named by the banner below.
  const anyInvested = netWorth.wallets.some((w) => w.invested !== null);
  const noDeposits = netWorth.wallets
    .filter((w) => anyInvested && w.invested === null && w.balance !== null)
    .map((w) => w.name);
  const needsBalance = netWorth.wallets
    .filter((w) => w.invested !== null && (w.balanceOutdated || w.balance === null))
    .map((w) => w.name);
  const percent = (value: number) => signed(value, (p) => number(p, { max: 1 }));

  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-meta">
        {netWorth.scope === 'mine' ? t('my_net_worth') : t('household_net_worth')}
      </p>
      <p data-testid="net-worth-total">
        <MoneyText
          amount={netWorth.total}
          currency="PLN"
          className="text-title sm:text-display block font-bold"
        />
      </p>
      {/* Held open while there is no chip, so the range toggle below doesn't move. */}
      <div className="min-h-6">
        {change && (
          <StatusPill
            variant={delta > 0 ? 'good' : delta < 0 ? 'over' : 'neutral'}
            {...(delta === 0 ? {} : { icon: delta > 0 ? ArrowUpRight : ArrowDownRight })}
            className="tnum h-auto min-h-6"
          >
            {`${delta > 0 ? '+' : ''}${money(change.amount, { currency: 'PLN' })}`}
            {change.percent !== null && ` (${percent(change.percent)}%)`}
            {` · ${t(`range_${range}`)} · ${t('includes_deposits')}`}
          </StatusPill>
        )}
      </div>
      {netWorth.invested !== null && (
        <dl className="text-meta flex flex-wrap gap-x-6 gap-y-1">
          <div className="flex gap-2">
            <dt className="text-muted-foreground">{t('invested')}</dt>
            <dd data-testid="net-worth-invested" className="tnum">
              {money(netWorth.invested, { currency: 'PLN' })}
            </dd>
          </div>
          {netWorth.gain !== null && (
            <div className="flex gap-2">
              <dt className="text-muted-foreground">{t('gain')}</dt>
              <dd data-testid="net-worth-gain">
                <Gain amount={netWorth.gain} currency="PLN" invested={netWorth.invested} />
              </dd>
            </div>
          )}
        </dl>
      )}
      {noDeposits.length > 0 && (
        <p className="text-muted-foreground text-meta">
          {t('gain_excludes_no_deposits', { wallets: noDeposits.join(', ') })}
        </p>
      )}
      {needsBalance.length > 0 && (
        <p className="text-warning text-meta">
          {t('gain_excludes_outdated', { wallets: needsBalance.join(', ') })}
        </p>
      )}
      {netWorth.incomplete && (
        <Banner variant="warning">
          {t('incomplete_warning', { wallets: missing.join(', ') })}
        </Banner>
      )}
    </div>
  );
}
