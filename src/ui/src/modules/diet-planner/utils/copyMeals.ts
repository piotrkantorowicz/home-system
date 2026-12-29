import { addDays, format, parseISO } from 'date-fns';

import type { components } from '../api/generated/schema';
import type { MealEntryDto } from '../api/hooks/useMeals';

type CreateMealEntryRequest = components['schemas']['CreateMealEntryRequest'];

/** `YYYY-MM-DD`, `days` after `date`. */
export function shiftDay(date: string, days: number): string {
  return format(addDays(parseISO(date.slice(0, 10)), days), 'yyyy-MM-dd');
}

/** A meal with a recipe, so not a snack. Only these can be moved or copied. */
export type PlannedMeal = MealEntryDto & { recipeId: string };

export function isPlanned(meal: MealEntryDto): meal is PlannedMeal {
  return meal.recipeId !== null;
}

/** Not with a recipe that was deleted or is no longer shared with the caller. */
export function canCopy(meal: MealEntryDto): meal is PlannedMeal {
  return isPlanned(meal) && meal.recipeAvailable;
}

/**
 * The same plan on another day: a new meal, not eaten yet. What was eaten instead stays with the
 * original. `personId` is whose plan it goes to; `undefined` = the caller.
 */
export function mealCopy(
  meal: PlannedMeal,
  date: string,
  personId: string | undefined,
): CreateMealEntryRequest {
  return {
    date,
    mealSlotId: meal.mealSlotId,
    recipeId: meal.recipeId,
    servings: meal.servings,
    notes: meal.notes,
    mealTime: meal.mealTime,
    sequenceOrder: meal.sequenceOrder,
    personId: personId ?? null,
  };
}

/** Finds a running copy into the week that starts on `weekFrom`. */
export function weekCopyKey(weekFrom: string, personId: string | undefined): readonly string[] {
  return ['copy-week', weekFrom, personId ?? 'me'];
}

/** A meal of a copied week, on its new day. */
export interface WeekCopyMeal {
  /** Of the meal it was copied from. */
  id: string;
  date: string;
  mealSlotId: string;
  slotName: string;
  recipeId: string;
  recipeName: string | null;
  /** The server said that it was saved, or it was found in the plan later. */
  copied: boolean;
}

/**
 * The meals of a week copy that are not in the plan. The plan decides: a meal can be saved although
 * its answer was lost, and a missing one can be added by hand.
 */
export function missingMeals(meals: WeekCopyMeal[], plan: MealEntryDto[]): WeekCopyMeal[] {
  const left = [...plan];
  const missing = (meal: WeekCopyMeal) => {
    const index = left.findIndex(
      (planned) =>
        planned.date.slice(0, 10) === meal.date &&
        planned.mealSlotId === meal.mealSlotId &&
        planned.recipeId === meal.recipeId,
    );
    if (index !== -1) left.splice(index, 1);
    return index === -1;
  };
  // The copied ones take their place first, so that one of two equal meals still counts as missing.
  meals.filter((meal) => meal.copied).forEach(missing);
  return meals.filter((meal) => !meal.copied).filter(missing);
}
