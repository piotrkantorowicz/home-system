import { useGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';

import { DayMealList } from './DayMealList';
import { DaySummaryCard } from './DaySummaryCard';

import type { MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';

interface Slot {
  id: string;
  name: string;
  defaultTime: string;
  sortOrder: number | string;
}

export interface DayViewProps {
  date: string;
  slots: Slot[];
  // Caller passes resolved meals for this date; placeholder data is hidden while loading.
  meals: MealEntryDto[];
  onAddMeal: (slotId: string) => void;
  onEditMeal: (meal: MealEntryDto) => void;
  onDeleteMeal: (meal: MealEntryDto) => void;
  onCopyMeal: (meal: MealEntryDto) => void;
  onMoveMeal: (meal: MealEntryDto) => void;
  onCompleteMeal: (meal: MealEntryDto) => void;
  onResetMeal: (meal: MealEntryDto) => void;
  onOverrideMeal: (meal: MealEntryDto) => void;
  canPlan?: boolean;
  canLog?: boolean;
  /** Viewing someone else's plan: badge meals, hide the caller-only summary card. */
  otherPerson?: boolean;
}

export function DayView({
  date,
  slots,
  meals,
  onAddMeal,
  onEditMeal,
  onDeleteMeal,
  onCopyMeal,
  onMoveMeal,
  onCompleteMeal,
  onResetMeal,
  onOverrideMeal,
  canPlan = true,
  canLog = true,
  otherPerson = false,
}: DayViewProps) {
  const goalsQuery = useGoals();

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <DayMealList
          slots={slots}
          meals={meals}
          onAddMeal={onAddMeal}
          onEditMeal={onEditMeal}
          onDeleteMeal={onDeleteMeal}
          onCopyMeal={onCopyMeal}
          onMoveMeal={onMoveMeal}
          onCompleteMeal={onCompleteMeal}
          onResetMeal={onResetMeal}
          onOverrideMeal={onOverrideMeal}
          canPlan={canPlan}
          canLog={canLog}
          showPerson={otherPerson}
        />
      </div>
      {otherPerson ? null : loadFailed(goalsQuery) ? (
        <LoadError queries={[goalsQuery]} />
      ) : (
        <DaySummaryCard date={date} meals={meals} goals={goalsQuery.data ?? null} />
      )}
    </div>
  );
}
