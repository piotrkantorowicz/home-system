import {
  type MealEntryDto,
  type OverrideMealEntryRequest,
  type UnavailableItem,
  useOverrideMeal,
} from '@modules/diet-planner/api/hooks/useMeals';
import { saveErrorKey } from '@shared/api/httpError';
import { Button } from '@shared/components/ui/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/Dialog';
import { Label } from '@shared/components/ui/Label';
import { useToast } from '@shared/context/ToastContext';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { EatenProductRows } from './EatenProductRows';
import { RecipePicker } from './RecipePicker';
import { readRows, recordedRows } from './productRows';

import type { PickedItem } from './pickers';

const NO_RECIPE: PickedItem = { id: '', name: '' };

export interface MealOverrideDialogProps {
  open: boolean;
  onClose: () => void;
  /** The entry as it is now: a modified one opens with what was recorded. */
  meal: Pick<MealEntryDto, 'id' | 'status' | 'actualRecipe' | 'actualProducts'>;
}

export function MealOverrideDialog({ open, onClose, meal }: MealOverrideDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const overrideMutation = useOverrideMeal();

  const [recipe, setRecipe] = useState(
    meal.status === 'Modified' && meal.actualRecipe
      ? { id: meal.actualRecipe.id, name: meal.actualRecipe.name }
      : NO_RECIPE,
  );
  const [productRows, setProductRows] = useState(() =>
    meal.status === 'Modified' ? recordedRows(meal) : [],
  );
  const [initial] = useState(() => JSON.stringify([recipe, productRows]));

  const { products, isIncomplete, tooLargeText, unavailableName } = readRows(productRows, t);
  const isRecipeUnpicked = recipe.id === '' && recipe.name.trim() !== '';
  const problem =
    isIncomplete || isRecipeUnpicked
      ? t('override_dialog.validation.incomplete')
      : (tooLargeText ??
        (recipe.id === '' && products.length === 0 ? t('override_dialog.validation.empty') : null));

  const unavailableText = (item: UnavailableItem) => {
    const { kind, id, hidden } = item;
    const isHidden = hidden === true || (meal.actualRecipe?.id === id && meal.actualRecipe.hidden);
    const name = kind === 'product' ? unavailableName(item) : isHidden ? undefined : recipe.name;
    return name
      ? t('override_dialog.unavailable.named', { name })
      : t(`override_dialog.unavailable.${kind}`);
  };

  const handleSubmit = async () => {
    const body: OverrideMealEntryRequest = {
      actualRecipeId: recipe.id === '' ? null : recipe.id,
      actualProducts: products,
    };

    try {
      await overrideMutation.mutateAsync({ id: meal.id, data: body });
      toast.success(t('calendar.meal_action_success.override'));
      onClose();
    } catch (error) {
      const { unavailable } = error as { unavailable?: UnavailableItem };
      toast.error(
        unavailable
          ? unavailableText(unavailable)
          : t(saveErrorKey(error, 'calendar.meal_action_error.override')),
      );
    }
  };

  return (
    <Dialog
      open={open}
      unsaved={JSON.stringify([recipe, productRows]) !== initial && !overrideMutation.isPending}
      onOpenChange={(v) => {
        // Closed while saving, it could be reopened with the old entry and then closed by this save.
        if (!v && !overrideMutation.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-w-lg"
        // Focusing the recipe field would open its list over the rest of the dialog.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('override_dialog.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('override_dialog.title')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-2">
            <Label htmlFor="override-recipe">{t('override_dialog.replace_recipe.heading')}</Label>
            <RecipePicker
              id="override-recipe"
              listLabel={t('override_dialog.replace_recipe.heading')}
              placeholder={t('override_dialog.replace_recipe.placeholder')}
              value={recipe}
              onChange={setRecipe}
            />
          </section>

          <EatenProductRows
            heading={t('override_dialog.add_products.heading')}
            rows={productRows}
            onChange={setProductRows}
            isSaving={overrideMutation.isPending}
          />

          {/* Always there: a live region that appears together with its text may not be read out. */}
          <p role="status" className="text-muted-foreground text-xs">
            {problem}
          </p>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={overrideMutation.isPending}>
              {t('override_dialog.cancel')}
            </Button>
          </DialogClose>
          <Button
            onClick={() => void handleSubmit()}
            disabled={problem !== null || overrideMutation.isPending}
          >
            {overrideMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t('common.saving')}
              </>
            ) : (
              t('override_dialog.submit')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
