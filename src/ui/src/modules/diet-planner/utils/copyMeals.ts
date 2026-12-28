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

/** Nobody can plan another person's private recipe, or one that was deleted since. */
export function canCopy(meal: MealEntryDto): meal is PlannedMeal {
  return isPlanned(meal) && !meal.recipeHidden && !meal.recipeDeleted;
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
