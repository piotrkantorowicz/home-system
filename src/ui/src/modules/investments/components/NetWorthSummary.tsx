import { Banner, StatusPill } from '@shared/components/ui';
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
  const { t, i18n } = useTranslation('investments');
  const { money } = useFormat();
  const change = history ? changeOverRange(history, range, netWorth.asOf, netWorth.total) : null;
  const missing = netWorth.wallets.filter((w) => w.rateMissing).map((w) => w.name);
  const delta = change ? toMinor(change.amount) : 0;
  const percent = new Intl.NumberFormat(i18n.language, {
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  });

  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-meta">
        {netWorth.scope === 'mine' ? t('my_net_worth') : t('household_net_worth')}
      </p>
      <p data-testid="net-worth-total" className="text-display tnum font-bold">
        {money(netWorth.total, { currency: 'PLN' })}
      </p>
      {/* Held open while there is no chip, so the range toggle below doesn't move. */}
      <div className="h-6">
        {change && (
          <StatusPill
            variant={delta > 0 ? 'good' : delta < 0 ? 'over' : 'neutral'}
            {...(delta === 0 ? {} : { icon: delta > 0 ? ArrowUpRight : ArrowDownRight })}
            className="tnum"
          >
            {`${delta > 0 ? '+' : ''}${money(change.amount, { currency: 'PLN' })}`}
            {change.percent !== null && ` (${percent.format(change.percent)}%)`}
            {` · ${t(`range_${range}`)}`}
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
      {netWorth.incomplete && (
        <Banner variant="warning">
          {t('incomplete_warning', { wallets: missing.join(', ') })}
        </Banner>
      )}
    </div>
  );
}
