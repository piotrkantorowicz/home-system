import { recipeImageOptions } from '@modules/diet-planner/api/hooks/useRecipeImage';
import { useObjectUrl } from '@modules/diet-planner/hooks/useObjectUrl';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { RecipeImage } from './RecipeImage';

import type { RecipeDto } from '../../api/hooks/useRecipes';

/** 4:3 on phones, 16:9 above, never taller than 320 px. */
export const RECIPE_COVER = 'aspect-4/3 max-h-80 w-full rounded-lg sm:aspect-video';

interface RecipePhotoContentProps {
  recipe: RecipeDto;
  scope: string;
  className: string;
}

export function RecipePhotoContent({ recipe, scope, className }: RecipePhotoContentProps) {
  const { t } = useTranslation('diet-planner');
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const image = useQuery({
    ...recipeImageOptions(recipe.id, recipe.image?.version ?? '', scope),
    enabled: !!recipe.image,
  });
  const imageUrl = useObjectUrl(image.isError ? null : image.data);
  const visibleUrl = imageUrl && imageUrl !== brokenUrl ? imageUrl : undefined;
  // The object URL follows the bytes one render later: still loading, not unavailable.
  const loading = image.isPending || (!image.isError && !!image.data && !imageUrl);

  if (!recipe.image) return <RecipeImage className={className} />;

  return (
    <section aria-label={t('recipe_photo.title')} className="flex flex-col gap-3">
      <RecipeImage
        src={visibleUrl}
        alt={t('recipe_photo.alt', { name: recipe.name })}
        className={className}
        onError={() => {
          setBrokenUrl(imageUrl ?? null);
        }}
      />
      {!visibleUrl ? (
        <p
          // Loading is only announced: a line that comes and goes would move the page.
          className={loading ? 'sr-only' : 'text-muted-foreground text-sm'}
          role="status"
        >
          {t(loading ? 'recipe_photo.loading' : 'recipe_photo.unavailable')}
        </p>
      ) : null}
    </section>
  );
}
