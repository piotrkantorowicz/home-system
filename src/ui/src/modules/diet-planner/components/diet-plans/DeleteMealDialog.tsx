import { type MealEntryDto, useDeleteMeal } from '@modules/diet-planner/api/hooks/useMeals';
import { isPlanned } from '@modules/diet-planner/utils/copyMeals';
import { eatenName } from '@modules/diet-planner/utils/eatenMeal';
import { saveErrorKey } from '@shared/api/httpError';
import { Button } from '@shared/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/Dialog';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useTranslation } from 'react-i18next';

import type { RefObject } from 'react';

export interface DeleteMealDialogProps {
  meal: MealEntryDto;
  /** Gets the focus after the meal is gone, together with the menu that opened this. */
  fallbackFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

/** Asks before a meal or a snack is deleted. Rendered only while it is open. */
export function DeleteMealDialog({ meal, fallbackFocus, onClose }: DeleteMealDialogProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const deleteMeal = useDeleteMeal();
  const planned = isPlanned(meal);

  const handleDelete = async () => {
    try {
      await deleteMeal.mutateAsync(meal.id);
      toast.success(t(planned ? 'meal_form.delete_success' : 'snack_form.delete_success'));
      onClose();
    } catch (error) {
      toast.error(
        t(saveErrorKey(error, planned ? 'meal_form.delete_error' : 'snack_form.delete_error')),
      );
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-sm" fallbackFocus={fallbackFocus}>
        <DialogHeader>
          <DialogTitle>
            {t(planned ? 'meal_form.delete_title' : 'snack_form.delete_title')}
          </DialogTitle>
        </DialogHeader>
        <DialogDescription>
          {t('meal_form.delete_description', {
            // A snack is named by its products.
            name: meal.recipeName ?? eatenName(meal, fmt.exactQuantity),
          })}
        </DialogDescription>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={deleteMeal.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="destructive"
            onClick={() => void handleDelete()}
            disabled={deleteMeal.isPending}
          >
            {deleteMeal.isPending ? t('common.deleting') : t('common.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
