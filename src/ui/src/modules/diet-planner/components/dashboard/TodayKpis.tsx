import { useHydrationConfig, useWaterIntake } from '@modules/diet-planner/api/hooks/useHydration';
import { useWeightEntries } from '@modules/diet-planner/api/hooks/useWeightEntries';
import { DEFAULT_GLASS_ML } from '@modules/diet-planner/components/GlassRow';
import { isWaterBehind, proteinDelta, weightSummary } from '@modules/diet-planner/utils/todayKpis';
import { isForbidden, loadFailed } from '@shared/api/httpError';
import { rearmSessionLost } from '@shared/auth/sessionLost';
import { Button, Card, StatusPill } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences } from '@shared/hooks/usePreferences';
import { focusHeadingWhenGone } from '@shared/lib/focusHeadingWhenGone';
import { weightInUnit } from '@shared/lib/format';
import { cn } from '@shared/lib/utils';
import { ArrowDownRight, ArrowUpRight, Beef, Clock, Droplet, Flame, Scale } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { Goal } from '@modules/diet-planner/api/hooks/useGoals';
import type { DailyNutrition } from '@modules/diet-planner/api/hooks/useMeals';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

const NO_DATA = '—';

interface TodayKpisProps {
  goals: Goal | null;
  /** Consumed nutrition of the last 7 days (gaps = nothing logged). */
  week: DailyNutrition[];
  /** Local calendar day, `YYYY-MM-DD`. */
  today: string;
}

/** The four headline figures of Today. A figure with no data shows a dash. */
export function TodayKpis({ goals, week, today }: TodayKpisProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { prefs } = usePreferences();
  const configQuery = useHydrationConfig();
  const intakeQuery = useWaterIntake(today);
  const weightQuery = useWeightEntries();

  const nutrition = week.find((d) => d.date.slice(0, 10) === today);
  // Sign, arrow and colour all follow the rounded value; no arrow for no change.
  const signed = (value: number, text: (abs: number) => string) =>
    `${value > 0 ? '+' : value < 0 ? '−' : '±'}${text(Math.abs(value))}`;
  const arrow = (value: number) =>
    value === 0 ? {} : { icon: value > 0 ? ArrowUpRight : ArrowDownRight };

  // Calories
  const target = goals?.dailyCalorieTarget ?? null;
  const eaten = Math.round(nutrition?.calories ?? 0);
  const left = target === null ? null : target - eaten;
  const unit = prefs.energyUnit;
  const figure = (kcal: number) => fmt.energy(kcal).slice(0, -unit.length).trim();

  // Protein
  const proteinTarget = goals?.proteinGrams ?? null;
  const proteinChange = proteinDelta(week, today);
  const protein = proteinChange === null ? null : Math.round(proteinChange);

  // Water
  const config = configQuery.data;
  const tracking = config?.trackWaterIntake !== false;
  const water =
    configQuery.isSuccess && intakeQuery.data && tracking ? intakeQuery.data.totalMl : null;
  const waterTarget = config?.dailyWaterTargetMl ?? null;
  const [amount = '', ...of] = (
    waterTarget === null ? fmt.volume(water ?? 0) : fmt.waterProgress(water ?? 0, waterTarget, '/')
  ).split(' ');
  const glasses = Math.ceil(
    ((waterTarget ?? 0) - (water ?? 0)) / (config?.glassSizeMl ?? DEFAULT_GLASS_ML),
  );

  // Weight
  const weight = weightSummary(weightQuery.data ?? [], today);
  // Rounded once, in the unit that is shown.
  const weightChange =
    weight?.deltaKg === null || !weight
      ? null
      : Math.round(weightInUnit(weight.deltaKg, prefs.weightUnit) * 10) / 10;
  const [kg = NO_DATA, kgUnit] = weight ? fmt.weight(weight.latestKg).split(' ') : [];

  return (
    <section
      aria-label={t('dashboard.kpi_label')}
      // One column where enlarged text leaves no room for two.
      className="gap-18px grid min-[17rem]:grid-cols-2 lg:grid-cols-4"
    >
      <KpiTile
        hero
        icon={Flame}
        iconClass="bg-card/55 text-highlight-ink dark:bg-highlight-ink/10"
        label={t(left !== null && left < 0 ? 'dashboard.kpi_over' : 'dashboard.kpi_left')}
        value={left === null ? NO_DATA : figure(Math.abs(left))}
        unit={left === null ? undefined : unit}
      >
        {target === null
          ? t('dashboard.kpi_no_goal')
          : nutrition
            ? t('dashboard.kpi_eaten_of', { eaten: figure(eaten), target: figure(target) })
            : t('dashboard.kpi_target', { target: figure(target) })}
      </KpiTile>

      <KpiTile
        icon={Beef}
        iconClass="bg-series-1"
        label={t('dashboard.goal_protein')}
        value={nutrition ? fmt.grams(nutrition.protein) : NO_DATA}
        unit={proteinTarget === null ? 'g' : `/ ${fmt.grams(proteinTarget)} g`}
      >
        {protein !== null && (
          <>
            <StatusPill variant={protein > 0 ? 'good' : 'neutral'} {...arrow(protein)}>
              {signed(protein, (g) => `${fmt.grams(g)} g`)}
            </StatusPill>
            {t('dashboard.kpi_vs_yesterday')}
          </>
        )}
      </KpiTile>

      <KpiTile
        icon={Droplet}
        iconClass="bg-series-2"
        label={t('dashboard.water_title')}
        value={water ? amount : NO_DATA}
        unit={tracking && configQuery.isSuccess ? of.join(' ') : undefined}
      >
        {!tracking ? (
          t('dashboard.kpi_water_off')
        ) : loadFailed(configQuery) || loadFailed(intakeQuery) ? (
          t('dashboard.kpi_load_error')
        ) : water === null ? null : waterTarget === null ? (
          t('hydration.no_goal')
        ) : glasses <= 0 ? (
          t('dashboard.kpi_water_reached')
        ) : (
          <>
            {isWaterBehind(water, waterTarget, new Date()) && (
              <StatusPill variant="over" icon={Clock}>
                {t('dashboard.kpi_behind')}
              </StatusPill>
            )}
            {t('dashboard.kpi_glasses', { count: glasses })}
          </>
        )}
      </KpiTile>

      <KpiTile
        icon={Scale}
        iconClass="bg-series-3"
        label={t('dashboard.kpi_weight')}
        value={kg}
        unit={kgUnit}
      >
        {loadFailed(weightQuery) ? (
          <>
            <span role="alert">{t('dashboard.kpi_load_error')}</span>
            {!isForbidden(weightQuery.error) && (
              <Button
                ref={focusHeadingWhenGone}
                size="xs"
                variant="outline"
                aria-label={`${t('common.load_error.retry')}: ${t('dashboard.kpi_weight')}`}
                aria-disabled={weightQuery.isFetching || undefined}
                className="aria-disabled:opacity-50"
                onClick={() => {
                  if (weightQuery.isFetching) return;
                  // As in Banner: a refused session may be shown again.
                  rearmSessionLost();
                  void weightQuery.refetch();
                }}
              >
                {t('common.load_error.retry')}
              </Button>
            )}
          </>
        ) : weight === null ? null : weightChange === null ? (
          t('dashboard.kpi_weighed_on', { date: fmt.dayShort(weight.latestDate) })
        ) : (
          <>
            <StatusPill variant="neutral" {...arrow(weightChange)}>
              {signed(weightChange, (d) => `${fmt.number(d, { max: 1 })} ${prefs.weightUnit}`)}
            </StatusPill>
            {t('dashboard.kpi_this_week')}
          </>
        )}
      </KpiTile>
    </section>
  );
}

interface KpiTileProps {
  icon: LucideIcon;
  iconClass: string;
  label: string;
  value: string;
  unit: string | undefined;
  /** The one highlight-filled tile. */
  hero?: boolean;
  children: ReactNode;
}

function KpiTile({ icon: Icon, iconClass, label, value, unit, hero, children }: KpiTileProps) {
  const quiet = hero ? 'opacity-75' : 'text-muted-foreground';
  return (
    <Card
      role="group"
      aria-label={label}
      className={cn('flex min-w-0 flex-col p-4 sm:p-5', hero && 'bg-highlight text-highlight-ink')}
    >
      <div className={cn('text-meta flex items-center gap-2 font-medium', quiet)}>
        <span
          aria-hidden="true"
          className={cn(
            'text-highlight-ink rounded-9px grid size-8 shrink-0 place-items-center',
            iconClass,
          )}
        >
          <Icon className="size-4" />
        </span>
        {label}
      </div>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5">
        <strong className="numeral text-[32px] leading-none font-semibold">{value}</strong>
        {unit ? <span className={cn('text-sm', quiet)}>{unit}</span> : null}
      </p>
      <div className={cn('mt-2 flex min-h-6 flex-wrap items-center gap-2 text-xs', quiet)}>
        {children}
      </div>
    </Card>
  );
}
