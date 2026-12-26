import { useRecipeImageScope } from '../../hooks/useRecipeImageScope';

import { RecipeImage } from './RecipeImage';
import { RECIPE_COVER, RecipePhotoContent } from './RecipePhotoContent';

import type { RecipeDto } from '../../api/hooks/useRecipes';

interface RecipePhotoProps {
  recipe: RecipeDto;
  /** Size, ratio and corners of the box. */
  className?: string;
}

export function RecipePhoto({ recipe, className = RECIPE_COVER }: RecipePhotoProps) {
  const scope = useRecipeImageScope();
  if (!scope) return <RecipeImage className={className} />;
  return (
    <RecipePhotoContent
      key={`${scope}:${recipe.id}`}
      recipe={recipe}
      scope={scope}
      className={className}
    />
  );
}
