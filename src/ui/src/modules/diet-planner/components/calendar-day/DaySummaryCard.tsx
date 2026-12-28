import { useHydrationConfig, useWaterIntake } from '@modules/diet-planner/api/hooks/useHydration';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Card, CardContent } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { Droplets } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { consumedNutrition, isConsumed } from '../../utils/consumedNutrition';
import { isPlanned } from '../../utils/copyMeals';
import { MacroProgressBar } from '../MacroProgressBar';

import type { MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';

interface Goals {
  dailyCalorieTarget: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
  fiberGrams: number | null;
}

export interface DaySummaryCardProps {
  date: string;
  meals: MealEntryDto[];
  goals: Goals | null | undefined;
  className?: string;
}

export function DaySummaryCard({ date, meals, goals, className }: DaySummaryCardProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const configQuery = useHydrationConfig();
  const intakeQuery = useWaterIntake(date);
  const waterFailed = loadFailed(configQuery) || loadFailed(intakeQuery);

  const totals = consumedNutrition(meals)[0] ?? {
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
  };

  const eaten = fmt.energyParts(totals.calories);
  const target = goals?.dailyCalorieTarget ?? null;
  const pct = target && target > 0 ? Math.min((totals.calories / target) * 100, 100) : null;

  // A snack was never planned, so it is not a meal of the plan that got eaten.
  const planned = meals.filter(isPlanned);
  const completed = planned.filter(isConsumed).length;
  const total = planned.length;

  const waterMl = intakeQuery.data?.totalMl ?? 0;
  const waterTarget = configQuery.data?.dailyWaterTargetMl ?? null;
  const waterPct =
    waterTarget !== null && waterTarget > 0 ? Math.min((waterMl / waterTarget) * 100, 100) : 0;

  return (
    <Card className={cn('lg:sticky lg:top-4', className)}>
      <CardContent className="space-y-6 p-5">
        {/* Calories */}
        <section className="text-center">
          <p className="text-muted-foreground text-0-7rem font-semibold tracking-widest uppercase">
            {t('dashboard.hero_eaten')}
          </p>
          <p className="tnum mt-1 text-4xl font-bold tracking-tight">
            <span data-testid="day-summary-calories">{eaten.amount}</span>{' '}
            <span className="text-muted-foreground text-sm font-normal">{eaten.unit}</span>
          </p>
          {target !== null && (
            <p className="text-muted-foreground mt-0.5 text-xs">
              {t('day_view.summary.of_target', { target: fmt.energy(target) })}
            </p>
          )}
          {pct !== null && (
            <div className="bg-track mt-3 h-2 overflow-hidden rounded-full">
              <div
                className="bg-primary h-full transition-all"
                style={{ width: `${String(pct)}%` }}
                data-testid="day-summary-calorie-bar"
              />
            </div>
          )}
        </section>

        {/* Macros */}
        <section className="space-y-3 border-t pt-4">
          <p className="text-muted-foreground text-0-7rem font-semibold tracking-widest uppercase">
            {t('day_view.summary.macros')}
          </p>
          <div className="space-y-2">
            <MacroProgressBar
              label={t('nutrition_summary.protein')}
              actual={totals.protein}
              goal={goals?.proteinGrams ?? null}
              fill="bg-protein"
            />
            <MacroProgressBar
              label={t('nutrition_summary.carbs')}
              actual={totals.carbs}
              goal={goals?.carbsGrams ?? null}
              fill="bg-carbs"
            />
            <MacroProgressBar
              label={t('nutrition_summary.fat')}
              actual={totals.fat}
              goal={goals?.fatGrams ?? null}
              fill="bg-fat"
            />
            <MacroProgressBar
              label={t('nutrition_summary.fiber')}
              actual={totals.fiber}
              goal={goals?.fiberGrams ?? null}
              fill="bg-fiber"
            />
          </div>
        </section>

        {/* Meals progress */}
        <section className="space-y-2 border-t pt-4">
          <div className="flex items-baseline justify-between">
            <p className="text-muted-foreground text-0-7rem font-semibold tracking-widest uppercase">
              {t('day_view.summary.meals')}
            </p>
            <span className="tnum text-sm font-semibold">
              {completed} / {total}
            </span>
          </div>
          {total > 0 && (
            <div className="bg-track h-2 overflow-hidden rounded-full">
              <div
                className="bg-good h-full transition-all"
                style={{ width: `${String((completed / total) * 100)}%` }}
              />
            </div>
          )}
        </section>

        {/* Hydration */}
        <section className="space-y-2 border-t pt-4">
          <div className="flex items-baseline justify-between">
            <p className="text-muted-foreground text-0-7rem font-semibold tracking-widest uppercase">
              <Droplets className="mr-1 inline-block h-3 w-3" />
              {t('day_view.summary.hydration')}
            </p>
            {waterFailed || intakeQuery.isPending ? null : (
              <span className="tnum text-sm font-semibold">
                {waterTarget === null
                  ? fmt.volume(waterMl)
                  : fmt.waterProgress(waterMl, waterTarget, t('dashboard.water_of'))}
              </span>
            )}
          </div>
          <LoadError queries={[configQuery, intakeQuery]} />
          {!waterFailed && waterTarget !== null && (
            <div className="bg-track h-2 overflow-hidden rounded-full">
              <div
                className="bg-water h-full transition-all"
                style={{ width: `${String(waterPct)}%` }}
                data-testid="day-summary-water-bar"
              />
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
