import { useWeightEntries } from '@modules/diet-planner/api/hooks/useWeightEntries';
import { weightSummary } from '@modules/diet-planner/utils/todayKpis';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Skeleton, StatusPill } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences } from '@shared/hooks/usePreferences';
import { weightInUnit } from '@shared/lib/format';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** One line of the Today summary: the latest weight and its change this week. */
export function WeightSummary({ date }: { date: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { prefs } = usePreferences();
  const query = useWeightEntries();

  if (loadFailed(query)) return <LoadError queries={[query]} title={t('dashboard.weight_title')} />;
  if (!query.data) return <Skeleton className="h-8 w-full" />;

  const weight = weightSummary(query.data, date);
  // Rounded once, in the unit that is shown. Sign, arrow and text all follow it; no arrow for no change.
  const change =
    weight === null || weight.deltaKg === null
      ? null
      : Math.round(weightInUnit(weight.deltaKg, prefs.weightUnit) * 10) / 10;
  const sign = change === null || change === 0 ? '±' : change > 0 ? '+' : '−';

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h3 className="text-label font-semibold">{t('dashboard.weight_title')}</h3>
      <p className="text-text-2 flex flex-wrap items-center gap-2 text-sm">
        <strong className="numeral text-foreground text-lg font-semibold">
          {weight === null ? '—' : fmt.weight(weight.latestKg)}
        </strong>
        {weight === null ? null : change === null ? (
          t('dashboard.weight_logged_on', { date: fmt.dayShort(weight.latestDate) })
        ) : (
          <>
            <StatusPill
              variant="neutral"
              {...(change === 0 ? {} : { icon: change > 0 ? ArrowUpRight : ArrowDownRight })}
            >
              {`${sign}${fmt.number(Math.abs(change), { max: 1 })} ${prefs.weightUnit}`}
            </StatusPill>
            {t('dashboard.weight_this_week')}
          </>
        )}
      </p>
    </div>
  );
}
