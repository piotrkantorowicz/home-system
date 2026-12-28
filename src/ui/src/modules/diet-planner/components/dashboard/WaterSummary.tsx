import { useHydrationConfig, useWaterIntake } from '@modules/diet-planner/api/hooks/useHydration';
import { useWaterActions } from '@modules/diet-planner/api/hooks/useWaterActions';
import { DEFAULT_GLASS_ML } from '@modules/diet-planner/components/GlassRow';
import { WaterCustomAmountPopover } from '@modules/diet-planner/components/WaterCustomAmountPopover';
import { isWaterBehind } from '@modules/diet-planner/utils/todayKpis';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Button, Skeleton, StatusPill } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

/** The Water column of the Today summary: progress toward the target and one-tap logging. */
export function WaterSummary({ date }: { date: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const configQuery = useHydrationConfig();
  const intakeQuery = useWaterIntake(date);
  const { add, pendingKeys } = useWaterActions(date);
  const config = configQuery.data;
  const total = intakeQuery.data?.totalMl ?? 0;
  const target = config?.dailyWaterTargetMl ?? null;
  const glass = config?.glassSizeMl ?? DEFAULT_GLASS_ML;
  // A glass and a bottle; when the glass is as large as the bottle, the usual glass instead.
  const quickAmounts = [...new Set([glass, 500, DEFAULT_GLASS_ML])].slice(0, 2);

  if (loadFailed(configQuery) || loadFailed(intakeQuery))
    return <LoadError queries={[configQuery, intakeQuery]} title={t('dashboard.water_title')} />;
  if (configQuery.isPending || intakeQuery.isPending) return <Skeleton className="h-32 w-full" />;
  if (config?.trackWaterIntake === false)
    return (
      <div className="flex flex-col gap-2">
        <h3 className="text-label font-semibold">{t('dashboard.water_title')}</h3>
        <Link
          to="/diet-planner/hydration"
          className="text-primary inline-flex min-h-11 items-center text-sm font-semibold"
        >
          {t('dashboard.water_settings')}
        </Link>
      </div>
    );

  const glassesToGo = target === null ? 0 : Math.ceil((target - total) / glass);

  // "1.3 of 2.5 L": the first token is the figure that gets the large type.
  const [amount = '', ...rest] = (
    target === null ? fmt.volume(total) : fmt.waterProgress(total, target, t('dashboard.water_of'))
  ).split(' ');

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="text-label font-semibold">{t('dashboard.water_title')}</h3>
      <p className="text-text-2 flex flex-wrap items-baseline gap-x-2 text-sm">
        <strong className="numeral text-foreground text-[32px] leading-none font-semibold">
          {amount}
        </strong>
        <span>{rest.join(' ')}</span>
      </p>
      {target === null ? (
        <p className="text-text-2 text-sm">
          {t('hydration.no_goal')}{' '}
          <Link to="/diet-planner/profile?section=hydration" className="text-primary font-semibold">
            {t('hydration.water_settings')}
          </Link>
        </p>
      ) : (
        <>
          <div
            role="progressbar"
            aria-label={t('dashboard.water_title')}
            aria-valuemin={0}
            aria-valuemax={target}
            aria-valuenow={Math.min(total, target)}
            className="bg-track h-2 overflow-hidden rounded-full"
          >
            <div
              className="bg-water h-full rounded-full"
              style={{
                width: `${String(target > 0 ? Math.min(100, (total / target) * 100) : 0)}%`,
              }}
            />
          </div>
          <p className="text-text-2 flex flex-wrap items-center gap-2 text-sm">
            {isWaterBehind(total, target, new Date()) && (
              <StatusPill variant="over" icon={Clock}>
                {t('dashboard.water_behind')}
              </StatusPill>
            )}
            {glassesToGo > 0
              ? t('dashboard.water_glasses', { count: glassesToGo })
              : t('dashboard.water_reached')}
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {quickAmounts.map((ml) => (
          <Button
            key={ml}
            variant="outline"
            className="flex-1 aria-disabled:pointer-events-none aria-disabled:opacity-50"
            // Not `disabled`, which drops keyboard focus; a second press is ignored anyway.
            aria-disabled={pendingKeys.has(`add-${String(ml)}`)}
            onClick={() => {
              add(ml);
            }}
          >
            +{fmt.volume(ml)}
          </Button>
        ))}
        <WaterCustomAmountPopover presets={[...new Set([glass, 500, 750])]} onAdd={add} />
      </div>
    </div>
  );
}
