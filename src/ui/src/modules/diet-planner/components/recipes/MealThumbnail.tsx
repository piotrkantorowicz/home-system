import { isReplaced } from '../../utils/eatenMeal';

import { RecipeThumbnail } from './RecipeThumbnail';

import type { MealEntryDto } from '../../api/hooks/useMeals';

interface MealThumbnailProps {
  meal: MealEntryDto;
  className?: string;
}

/** Decorative picture of what the meal's name says: the recipe eaten when it was replaced, none for products only, else the planned one. */
export function MealThumbnail({ meal, className }: MealThumbnailProps) {
  // Products instead of the recipe have no picture; the planned one would show what was not eaten.
  const recipe =
    meal.actualRecipe ??
    (isReplaced(meal)
      ? { id: meal.recipeId ?? meal.id, image: null }
      : { id: meal.recipeId ?? meal.id, image: meal.recipeImage });
  // A replacement mounts anew, so it never shows the other recipe's picture meanwhile.
  return (
    <RecipeThumbnail
      key={`${recipe.id}-${String(isReplaced(meal))}`}
      id={recipe.id}
      image={recipe.image}
      {...(className ? { className } : {})}
    />
  );
}
