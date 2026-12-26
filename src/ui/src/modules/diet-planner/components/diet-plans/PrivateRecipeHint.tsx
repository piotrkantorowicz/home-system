import { useRecipe, useShareRecipe } from '@modules/diet-planner/api/hooks/useRecipes';
import { Banner } from '@shared/components/ui/Banner';
import { Button } from '@shared/components/ui/Button';
import { useToast } from '@shared/context/ToastContext';
import { useTranslation } from 'react-i18next';

import { sharesPrivateProduct } from '../../utils/sharesPrivateProduct';

interface PrivateRecipeHintProps {
  recipeId: string;
}

/** Says that the person a private recipe is planned for cannot open it, and offers to share it. */
export function PrivateRecipeHint({ recipeId }: PrivateRecipeHintProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data: recipe } = useRecipe(recipeId);
  const share = useShareRecipe(recipeId);

  if (!recipe?.isOwner || recipe.visibility !== 'Private') return null;

  return (
    <Banner variant="info">
      <p>{t('meal_form.private_recipe_hint')}</p>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="mt-2"
        disabled={share.isPending}
        onClick={() => {
          share.mutate(undefined, {
            onSuccess: () => {
              toast.success(t('meal_form.private_recipe_shared'));
            },
            onError: (error) => {
              toast.error(
                t(
                  sharesPrivateProduct(error)
                    ? 'recipe_form.private_product_error'
                    : 'meal_form.private_recipe_share_error',
                ),
              );
            },
          });
        }}
      >
        {t('meal_form.private_recipe_share')}
      </Button>
    </Banner>
  );
}
