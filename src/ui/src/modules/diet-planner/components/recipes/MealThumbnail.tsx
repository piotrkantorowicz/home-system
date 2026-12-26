import { RecipeThumbnail } from './RecipeThumbnail';

import type { MealEntryDto } from '../../api/hooks/useMeals';

interface MealThumbnailProps {
  meal: MealEntryDto;
  className?: string;
}

/** Decorative picture of what the meal's name says: the recipe eaten when it was replaced, else the planned one. */
export function MealThumbnail({ meal, className }: MealThumbnailProps) {
  const recipe = meal.actualRecipe ?? { id: meal.recipeId, image: meal.recipeImage };
  // A replacement mounts anew, so it never shows the other recipe's picture meanwhile.
  return (
    <RecipeThumbnail
      key={recipe.id}
      id={recipe.id}
      image={recipe.image}
      {...(className ? { className } : {})}
    />
  );
}
