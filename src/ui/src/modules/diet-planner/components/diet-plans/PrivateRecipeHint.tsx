import { useRecipe, useShareRecipe } from '@modules/diet-planner/api/hooks/useRecipes';
import { saveErrorKey } from '@shared/api/httpError';
import { Banner } from '@shared/components/ui/Banner';
import { Button } from '@shared/components/ui/Button';
import { useToast } from '@shared/context/ToastContext';
import { useTranslation } from 'react-i18next';

import { sharesPrivateProduct } from '../../utils/sharesPrivateProduct';

interface PrivateRecipeHintProps {
  recipeId: string;
  /** The focused button goes away with the hint; put the focus somewhere else. */
  onFocusLost: () => void;
}

/** Says that others cannot open the private recipe that is being planned, and offers to share it. */
export function PrivateRecipeHint({ recipeId, onFocusLost }: PrivateRecipeHintProps) {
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
        className="mt-2 aria-disabled:cursor-default aria-disabled:opacity-50"
        // Not `disabled`: that would drop the keyboard focus while saving.
        aria-disabled={share.isPending || undefined}
        aria-busy={share.isPending || undefined}
        onClick={(e) => {
          if (share.isPending) return;
          const button = e.currentTarget;
          share.mutate(undefined, {
            onSuccess: () => {
              toast.success(t('meal_form.private_recipe_shared'));
              if (document.activeElement === button) onFocusLost();
            },
            onError: (error) => {
              toast.error(
                t(
                  sharesPrivateProduct(error)
                    ? 'recipe_form.private_product_error'
                    : saveErrorKey(error, 'meal_form.private_recipe_share_error'),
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
