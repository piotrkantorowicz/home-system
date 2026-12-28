import { useUpdateMeal } from '@modules/diet-planner/api/hooks/useMeals';
import { saveErrorKey } from '@shared/api/httpError';
import { Button } from '@shared/components/ui/Button';
import { DatePicker } from '@shared/components/ui/DatePicker';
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
import { Select } from '@shared/components/ui/Select';
import { useToast } from '@shared/context/ToastContext';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { useId, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import type { PlannedMeal } from '@modules/diet-planner/utils/copyMeals';

interface MoveMealDialogProps {
  meal: PlannedMeal;
  /** The meal slots of the person whose meal it is. */
  slots: { id: string; name: string }[];
  /** Gets the focus after a move, which takes the meal away from where its menu was opened. */
  fallbackFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

/** Moves a meal to another day or slot; everything else about it stays. */
export function MoveMealDialog({ meal, slots, fallbackFocus, onClose }: MoveMealDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const id = useId();
  const singleFlight = useSingleFlight();
  const updateMeal = useUpdateMeal();
  const from = meal.date.slice(0, 10);
  const [date, setDate] = useState(from);
  const [slotId, setSlotId] = useState(meal.mealSlotId);
  const sameSlot = slotId === meal.mealSlotId;
  const unmoved = date === from && sameSlot;

  const save = async () => {
    try {
      await updateMeal.mutateAsync({
        id: meal.id,
        data: {
          date,
          mealSlotId: slotId,
          recipeId: meal.recipeId,
          servings: meal.servings,
          notes: meal.notes,
          // A time of its own belongs to the old slot: breakfast at 7:30 is no dinner at 7:30.
          mealTime: sameSlot ? meal.mealTime : null,
          // The old position means nothing on another day or in another slot.
          sequenceOrder: null,
        },
      });
      toast.success(t('calendar.move_meal.success'));
      onClose();
    } catch (error) {
      toast.error(t(saveErrorKey(error, 'calendar.move_meal.error')));
    }
  };

  return (
    <Dialog
      open
      unsaved={!unmoved && !updateMeal.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-sm" fallbackFocus={fallbackFocus}>
        <DialogHeader>
          <DialogTitle>{t('calendar.move_meal.title')}</DialogTitle>
          <DialogDescription>{meal.recipeName}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void singleFlight(save);
          }}
        >
          <div className="space-y-1.5">
            <Label id={`${id}-date`}>{t('meal_form.date_label')}</Label>
            <DatePicker
              labelledBy={`${id}-date`}
              value={date}
              onChange={(day) => {
                // Pressing the chosen day again clears it; a meal always has a day.
                if (day !== null) setDate(day);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-slot`}>{t('meal_form.meal_type_label')}</Label>
            <Select
              id={`${id}-slot`}
              value={slotId}
              onChange={(e) => {
                setSlotId(e.target.value);
              }}
            >
              {slots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.name}
                </option>
              ))}
            </Select>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={updateMeal.isPending}>
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={unmoved || updateMeal.isPending}>
              {updateMeal.isPending ? t('common.saving') : t('calendar.move_meal.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
