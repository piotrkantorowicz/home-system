import { describe, expect, it } from 'vitest';

import { missingMeals, type WeekCopyMeal } from './copyMeals';

import type { MealEntryDto } from '../api/hooks/useMeals';

const copy = (id: string, copied: boolean, over: Partial<WeekCopyMeal> = {}): WeekCopyMeal => ({
  id,
  date: '2026-10-05',
  mealSlotId: 'breakfast',
  slotName: 'Breakfast',
  recipeId: 'oats',
  recipeName: 'Oats',
  copied,
  ...over,
});
// REASON: only the fields that tell which meal it is are read.
const planned = (over: Partial<MealEntryDto> = {}) =>
  ({ date: '2026-10-05', mealSlotId: 'breakfast', recipeId: 'oats', ...over }) as MealEntryDto;
const ids = (meals: WeekCopyMeal[]) => meals.map((meal) => meal.id);

describe('missingMeals', () => {
  it('names the failed ones while the plan is loading', () => {
    expect(ids(missingMeals([copy('a', true), copy('b', false)], undefined))).toEqual(['b']);
  });

  it('counts one of two equal meals as missing when the plan has one', () => {
    expect(ids(missingMeals([copy('a', false), copy('b', true)], [planned()]))).toEqual(['a']);
  });

  it('drops a meal that is in the plan after all', () => {
    const meals = [copy('a', true), copy('b', false)];

    expect(missingMeals(meals, [planned(), planned()])).toEqual([]);
  });

  it.each([{ date: '2026-10-06' }, { mealSlotId: 'lunch' }, { recipeId: 'soup' }])(
    'keeps a meal when the plan only has another one (%o)',
    (other) => {
      expect(ids(missingMeals([copy('a', false)], [planned(other)]))).toEqual(['a']);
    },
  );
});
