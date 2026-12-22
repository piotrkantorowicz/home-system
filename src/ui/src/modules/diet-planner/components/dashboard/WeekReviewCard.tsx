import { mealsOptions } from '@modules/diet-planner/api/hooks/useMeals';
import { consumedNutrition } from '@modules/diet-planner/utils/consumedNutrition';
import { lastDates } from '@modules/diet-planner/utils/waterHistory';
import { buildWeekHistory } from '@modules/diet-planner/utils/weekHistory';
import {
  Banner,
  Card,
  DailyBars,
  MetricTile,
  SegmentedControl,
  Skeleton,
  type DailyBar,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences } from '@shared/hooks/usePreferences';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import type { DailyNutrition } from '@modules/diet-planner/api/hooks/useMeals';

interface WeekReviewCardProps {
  /** Consumed nutrition per day (any order, gaps = nothing logged). */
  week: DailyNutrition[];
  target: number | null;
  /** Local calendar day, `YYYY-MM-DD`; the last of the seven bars. */
  today: string;
}

const MONTH_DAYS = 30;

/** Calories of the last 7 or 30 days against the daily target, with full-day averages. */
export function WeekReviewCard({ week, target, today }: WeekReviewCardProps) {
  const { t, i18n } = useTranslation();
  const fmt = useFormat();
  const { prefs } = usePreferences();
  const unit = prefs.energyUnit;
  const figure = (kcal: number) => fmt.energy(kcal).slice(0, -unit.length).trim();

  // In the URL so the choice survives a reload.
  const [params, setParams] = useSearchParams();
  const month = params.get('range') === 'month';
  const count = month ? MONTH_DAYS : 7;
  const [from = today] = lastDates(today, MONTH_DAYS);
  const monthQuery = useQuery({ ...mealsOptions({ from, to: today }), enabled: month });

  const nutrition = month ? consumedNutrition(monthQuery.data ?? []) : week;
  const title = t(month ? 'dashboard.month_review_title' : 'dashboard.week_review_title');
  const history = buildWeekHistory(nutrition, today, target, count);
  const nothingLogged = history.days.every((day) => day.calories === null);

  const bars: DailyBar[] = history.days.map((day, index) => {
    const date = new Date(`${day.date}T00:00:00`);
    return {
      key: day.date,
      // 30 columns leave no room for weekdays: date only, every 7th counting back from today.
      label: month ? '' : date.toLocaleDateString(i18n.language, { weekday: 'short' }),
      sublabel:
        month && (count - 1 - index) % 7 !== 0
          ? ''
          : date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'numeric' }),
      value: day.calories,
      text: day.calories === null ? '' : figure(day.calories),
      over: day.over,
      isToday: day.isToday,
      srText: `${date.toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}: ${
        day.calories === null ? t('dashboard.nothing_logged') : fmt.energy(day.calories)
      }`,
    };
  });

  return (
    <Card className="flex min-w-0 flex-col gap-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-15px font-bold">{title}</div>
        <SegmentedControl
          label={t('dashboard.range_label')}
          options={[
            { value: 'week', label: t('dashboard.range_week') },
            { value: 'month', label: t('dashboard.range_month') },
          ]}
          value={month ? 'month' : 'week'}
          onChange={(range) => {
            setParams(
              (current) => {
                if (range === 'month') current.set('range', range);
                else current.delete('range');
                return current;
              },
              { replace: true },
            );
          }}
        />
      </div>
      {month && monthQuery.isError ? (
        <Banner
          variant="error"
          onRetry={() => {
            void monthQuery.refetch();
          }}
          retryLabel={t('dashboard.retry')}
        >
          {t('dashboard.data_error')}
        </Banner>
      ) : month && monthQuery.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : nothingLogged ? (
        <p className="text-text-2 text-sm">
          {t(month ? 'dashboard.month_empty' : 'dashboard.week_empty')}
        </p>
      ) : (
        <>
          <DailyBars
            days={bars}
            target={target}
            {...(target === null
              ? {}
              : { targetLabel: t('dashboard.hero_target_amount', { amount: fmt.energy(target) }) })}
            ariaLabel={title}
            tone="series"
            compact={month}
            overLabel={t('dashboard.week_over_marker')}
            missingText="—"
          />
          <p className="text-text-2 text-sm">{t('dashboard.week_partial')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <MetricTile
              label={t('dashboard.week_avg_full_days')}
              value={history.avgCalories === null ? '—' : figure(history.avgCalories)}
              {...(history.avgCalories === null ? {} : { hint: unit })}
            />
            <MetricTile
              label={t('dashboard.week_over_days')}
              value={target === null || history.fullDays === 0 ? '—' : String(history.overDays)}
              accent={history.overDays > 0 ? 'fat' : 'default'}
            />
            <MetricTile
              label={t('dashboard.week_avg_protein')}
              value={history.avgProtein === null ? '—' : fmt.grams(history.avgProtein)}
              {...(history.avgProtein === null ? {} : { hint: 'g' })}
            />
          </div>
        </>
      )}
    </Card>
  );
}
