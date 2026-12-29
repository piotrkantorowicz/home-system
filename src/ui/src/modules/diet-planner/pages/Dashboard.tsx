import { useGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { useMealSchedule } from '@modules/diet-planner/api/hooks/useMealSchedule';
import { useCreateMeal, useMeals } from '@modules/diet-planner/api/hooks/useMeals';
import { LogWaterButton } from '@modules/diet-planner/components/dashboard/LogWaterButton';
import { TodayMeals } from '@modules/diet-planner/components/dashboard/TodayMeals';
import { TodaySummary } from '@modules/diet-planner/components/dashboard/TodaySummary';
import { WeekReviewCard } from '@modules/diet-planner/components/dashboard/WeekReviewCard';
import { MealForm } from '@modules/diet-planner/components/diet-plans/MealForm';
import { SnackDialog } from '@modules/diet-planner/components/diet-plans/SnackDialog';
import { GoalsForm } from '@modules/diet-planner/components/settings';
import { useHousehold } from '@modules/household';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Button,
  PageContainer,
  PageHeader,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { Apple, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { consumedNutrition } from '../utils/consumedNutrition';
import { mealAccess } from '../utils/householdAccess';
import { nextFreeSlot } from '../utils/nextFreeSlot';
import { planWeek } from '../utils/planWeek';
import { slotAt } from '../utils/slotAt';

function toDateString(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

export default function Dashboard() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const { myRole, myPersonId } = useHousehold();
  const { canPlan, canLog } = mealAccess(myRole, myPersonId ?? undefined, undefined);
  const [goalsSheetOpen, setGoalsSheetOpen] = useState(false);
  const [mealFormOpen, setMealFormOpen] = useState(false);
  const [snackFormOpen, setSnackFormOpen] = useState(false);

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
  // Only a suggestion for the form, which reports a schedule that did not load itself.
  const slots = useMealSchedule().data?.slots ?? [];
  // None until today's meals are known: every slot would look free.
  const suggestedSlot =
    mealsLoading || mealsFailed ? undefined : nextFreeSlot(slots, todayMeals, now);

  const week = consumedNutrition(mealsQuery.data ?? []);
  const todayNutrition = week.find((d) => d.date.slice(0, 10) === today);

  const dateLabel = fmt.dayLong(now, { year: true });

  const weekOfPlan = goalsData?.planStartDate ? planWeek(goalsData.planStartDate, today) : null;

  const handleCreateMeal = async (data: {
    date: string;
    mealSlotId: string;
    recipeId: string;
    servings: number;
    notes: string;
    mealTime: string | null;
    clientRequestId: string;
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
      <PageHeader
        className="mb-0"
        title={t('dashboard.today_title')}
        subtitle={
          weekOfPlan === null
            ? dateLabel
            : `${dateLabel} · ${t('dashboard.plan_week', { week: weekOfPlan })}`
        }
        actions={
          <>
            <LogWaterButton date={today} />
            {canLog && (
              <Button
                variant="outline"
                size="xl"
                onClick={() => {
                  setSnackFormOpen(true);
                }}
              >
                <Apple className="size-4" />
                {t('snack_form.add_title')}
              </Button>
            )}
            {canPlan && (
              <Button
                size="xl"
                onClick={() => {
                  setMealFormOpen(true);
                }}
              >
                <Plus className="size-4" />
                {t('dashboard.plan_meal')}
              </Button>
            )}
          </>
        }
      />

      {loadFailed(goalsQuery) || mealsFailed ? (
        <LoadError queries={[goalsQuery, mealsQuery]} />
      ) : goalsQuery.isPending || mealsLoading ? (
        <Skeleton className="h-52 w-full" />
      ) : (
        <TodaySummary
          goals={goalsData}
          nutrition={todayNutrition}
          date={today}
          onSetGoals={() => {
            setGoalsSheetOpen(true);
          }}
        />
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
        initialMealSlotId={suggestedSlot}
        onClose={() => {
          setMealFormOpen(false);
        }}
        onSubmit={handleCreateMeal}
      />
      {snackFormOpen && (
        <SnackDialog
          initialDate={today}
          initialSlotId={slotAt(slots, now)}
          onClose={() => {
            setSnackFormOpen(false);
          }}
        />
      )}
    </PageContainer>
  );
}
