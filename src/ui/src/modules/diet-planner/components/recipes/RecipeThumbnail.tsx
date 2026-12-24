import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { recipeImageOptions } from '../../api/hooks/useRecipeImage';
import { useNearViewport } from '../../hooks/useNearViewport';
import { useObjectUrl } from '../../hooks/useObjectUrl';
import { useRecipeImageScope } from '../../hooks/useRecipeImageScope';

import { RecipeImage } from './RecipeImage';

import type { RecipeDto } from '../../api/hooks/useRecipes';

interface RecipeThumbnailProps {
  id: string;
  image: RecipeDto['image'] | undefined;
  className?: string;
}

/** Decorative picture of a recipe. Loads the photo once the box comes near the viewport. */
export function RecipeThumbnail({ id, image, className }: RecipeThumbnailProps) {
  const scope = useRecipeImageScope();
  const [ref, near] = useNearViewport();
  const [broken, setBroken] = useState<Blob | null>(null);
  const { data, isError } = useQuery({
    ...recipeImageOptions(id, image?.version ?? '', scope ?? '', 'thumbnail'),
    enabled: near && !!scope && !!image,
  });
  const url = useObjectUrl(isError || data === broken ? null : data);

  return (
    <RecipeImage
      ref={ref}
      src={url}
      className={className}
      onError={() => {
        setBroken(data ?? null);
      }}
    />
  );
}
