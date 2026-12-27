import { useGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { useCreateMeal, useMeals } from '@modules/diet-planner/api/hooks/useMeals';
import { TodayKpis } from '@modules/diet-planner/components/dashboard/TodayKpis';
import { TodayMeals } from '@modules/diet-planner/components/dashboard/TodayMeals';
import { TodaySummary } from '@modules/diet-planner/components/dashboard/TodaySummary';
import { WeekReviewCard } from '@modules/diet-planner/components/dashboard/WeekReviewCard';
import { MealForm } from '@modules/diet-planner/components/diet-plans/MealForm';
import { GoalsForm } from '@modules/diet-planner/components/settings';
import { useHousehold } from '@modules/household';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Button,
  PageContainer,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { Droplet, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { consumedNutrition } from '../utils/consumedNutrition';
import { mealAccess } from '../utils/householdAccess';
import { planWeek } from '../utils/planWeek';

function toDateString(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const { myRole, myPersonId } = useHousehold();
  const { canPlan, canLog } = mealAccess(myRole, myPersonId ?? undefined, undefined);
  const [goalsSheetOpen, setGoalsSheetOpen] = useState(false);
  const [mealFormOpen, setMealFormOpen] = useState(false);

  const now = new Date();
  const today = toDateString(now);
  const start = new Date(now);
  start.setDate(start.getDate() - 6);
  const weekAgo = toDateString(start);

  const goalsQuery = useGoals();
  const goalsData = goalsQuery.data ?? null;
  const mealsQuery = useMeals({ from: weekAgo, to: today });
  const mealsLoading = mealsQuery.isPending || mealsQuery.isPlaceholderData;
  const mealsFailed = loadFailed(mealsQuery);
  const todayMeals = (mealsQuery.data ?? []).filter((meal) => meal.date.slice(0, 10) === today);
  const createMeal = useCreateMeal();

  const week = consumedNutrition(mealsQuery.data ?? []);
  const todayNutrition = week.find((d) => d.date.slice(0, 10) === today);

  const dateLabel = now.toLocaleDateString(i18n.language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const weekOfPlan = goalsData?.planStartDate ? planWeek(goalsData.planStartDate, today) : null;

  const handleCreateMeal = async (data: {
    date: string;
    mealSlotId: string;
    recipeId: string;
    servings: number;
    notes: string;
    mealTime: string | null;
  }) => {
    try {
      await createMeal.mutateAsync({ ...data, sequenceOrder: null });
      toast.success(t('meal_form.add_success'));
      return true;
    } catch (error) {
      toast.error(t(saveErrorKey(error, 'meal_form.add_error')));
      return false;
    }
  };

  return (
    <PageContainer className="animate-fade-in flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-bold">{t('dashboard.today_title')}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {dateLabel}
            {weekOfPlan === null ? null : ` · ${t('dashboard.plan_week', { week: weekOfPlan })}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button size="xl" variant="outline" asChild>
            <Link to="/diet-planner/hydration">
              <Droplet className="size-4" />
              {t('dashboard.log_water')}
            </Link>
          </Button>
          {canPlan && (
            <Button
              size="xl"
              onClick={() => {
                setMealFormOpen(true);
              }}
            >
              <Plus className="size-4" />
              {t('dashboard.log_meal')}
            </Button>
          )}
        </div>
      </div>

      {loadFailed(goalsQuery) || mealsFailed ? (
        <LoadError queries={[goalsQuery, mealsQuery]} />
      ) : goalsQuery.isPending || mealsLoading ? (
        <Skeleton className="h-52 w-full" />
      ) : (
        <>
          <TodayKpis goals={goalsData} week={week} today={today} />
          <TodaySummary
            goals={goalsData}
            nutrition={todayNutrition}
            date={today}
            onSetGoals={() => {
              setGoalsSheetOpen(true);
            }}
          />
        </>
      )}

      <div className="gap-18px grid grid-cols-1 items-start xl:grid-cols-2">
        {!mealsFailed && (
          <TodayMeals
            meals={todayMeals}
            target={goalsData?.dailyCalorieTarget ?? null}
            loading={mealsLoading}
            canPlan={canPlan}
            canLog={canLog}
            onAddMeal={() => {
              setMealFormOpen(true);
            }}
          />
        )}
        {!mealsFailed && !mealsLoading && (
          <WeekReviewCard
            week={week}
            target={goalsData?.dailyCalorieTarget ?? null}
            today={today}
          />
        )}
      </div>

      <Sheet open={goalsSheetOpen} onOpenChange={setGoalsSheetOpen}>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>{t('sheets.goals.title')}</SheetTitle>
            <SheetDescription>{t('sheets.goals.description')}</SheetDescription>
          </SheetHeader>
          <div className="mt-6 overflow-y-auto">
            <GoalsForm
              onSuccess={() => {
                setGoalsSheetOpen(false);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>

      <MealForm
        // A new form each time it opens, as in the calendar.
        key={String(mealFormOpen)}
        open={mealFormOpen}
        mode="create"
        initialDate={today}
        onClose={() => {
          setMealFormOpen(false);
        }}
        onSubmit={handleCreateMeal}
      />
    </PageContainer>
  );
}
