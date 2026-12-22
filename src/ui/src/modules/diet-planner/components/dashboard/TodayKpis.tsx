import { useHydrationConfig, useWaterIntake } from '@modules/diet-planner/api/hooks/useHydration';
import { useWeightEntries } from '@modules/diet-planner/api/hooks/useWeightEntries';
import { DEFAULT_GLASS_ML, DEFAULT_TARGET_ML } from '@modules/diet-planner/components/GlassRow';
import { isWaterBehind, proteinDelta, weightSummary } from '@modules/diet-planner/utils/todayKpis';
import { Card, StatusPill } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences } from '@shared/hooks/usePreferences';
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
  const signed = (value: number, text: (abs: number) => string) =>
    `${value > 0 ? '+' : value < 0 ? '−' : '±'}${text(Math.abs(value))}`;

  // Calories
  const target = goals?.dailyCalorieTarget ?? null;
  const eaten = Math.round(nutrition?.calories ?? 0);
  const left = target === null ? null : target - eaten;
  const unit = prefs.energyUnit;
  const figure = (kcal: number) => fmt.energy(kcal).slice(0, -unit.length).trim();

  // Protein
  const proteinTarget = goals?.proteinGrams ?? null;
  const protein = proteinDelta(week, today);

  // Water
  const config = configQuery.data;
  const tracking = config?.trackWaterIntake !== false;
  const water = configQuery.data && intakeQuery.data && tracking ? intakeQuery.data.totalMl : null;
  const waterTarget = config?.dailyWaterTargetMl ?? DEFAULT_TARGET_ML;
  const [amount = '', ...of] = fmt.waterProgress(water ?? 0, waterTarget, '/').split(' ');
  const glasses = Math.ceil(
    (waterTarget - (water ?? 0)) / (config?.glassSizeMl ?? DEFAULT_GLASS_ML),
  );

  // Weight
  const weight = weightSummary(weightQuery.data ?? [], today);
  const [kg = NO_DATA, kgUnit] = weight ? fmt.weight(weight.latestKg).split(' ') : [];

  return (
    <section
      aria-label={t('dashboard.kpi_label')}
      className="gap-18px grid grid-cols-2 lg:grid-cols-4"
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
            : t('dashboard.nothing_logged')}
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
            <StatusPill
              variant={protein > 0 ? 'good' : 'neutral'}
              icon={protein < 0 ? ArrowDownRight : ArrowUpRight}
            >
              {signed(Math.round(protein), (g) => `${fmt.grams(g)} g`)}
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
        unit={tracking ? of.join(' ') : undefined}
      >
        {!tracking ? (
          t('dashboard.kpi_water_off')
        ) : configQuery.isError || intakeQuery.isError ? (
          t('dashboard.kpi_load_error')
        ) : water === null ? null : glasses <= 0 ? (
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
        {weightQuery.isError ? (
          t('dashboard.kpi_load_error')
        ) : weight === null ? null : weight.deltaKg === null ? (
          t('dashboard.kpi_weighed_on', { date: fmt.dayShort(weight.latestDate) })
        ) : (
          <>
            <StatusPill variant="neutral" icon={weight.deltaKg < 0 ? ArrowDownRight : ArrowUpRight}>
              {signed(Math.round(weight.deltaKg * 10) / 10, (d) => fmt.weight(d))}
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
