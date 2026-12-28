import { useCopyMeals, type MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';
import { mealCopy, shiftDay } from '@modules/diet-planner/utils/copyMeals';
import { saveErrorKey } from '@shared/api/httpError';
import { Button } from '@shared/components/ui/Button';
import { Calendar } from '@shared/components/ui/Calendar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/Dialog';
import { useToast } from '@shared/context/ToastContext';
import { usePreferences } from '@shared/hooks/usePreferences';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { format, parseISO } from 'date-fns';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface CopyMealDialogProps {
  meal: MealEntryDto;
  /** Whose plan is shown; `undefined` = the caller's. */
  personId: string | undefined;
  onClose: () => void;
}

/** Plans the same meal on any number of other days. */
export function CopyMealDialog({ meal, personId, onClose }: CopyMealDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const { prefs } = usePreferences();
  const singleFlight = useSingleFlight();
  const copyMeals = useCopyMeals();
  const from = meal.date.slice(0, 10);
  const [days, setDays] = useState<string[]>([]);

  const save = async () => {
    const { copied, failed, error } = await copyMeals.mutateAsync(
      // The position among the meals of its own day means nothing on another one.
      days.toSorted().map((day) => ({ ...mealCopy(meal, day, personId), sequenceOrder: null })),
    );
    if (failed.length === 0) {
      toast.success(t('calendar.copy_meal.success', { count: copied }));
      onClose();
      return;
    }
    // Only what is missing stays chosen, so that trying again plans no day twice.
    setDays(failed.map((request) => request.date));
    toast.error(
      copied === 0
        ? t(saveErrorKey(error, 'calendar.copy_meal.error'))
        : t('calendar.copy_meal.partial', { copied, total: copied + failed.length }),
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Closed while copying, it could be opened again and plan the same days twice.
        if (!open && !copyMeals.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('calendar.copy_meal.title')}</DialogTitle>
          <DialogDescription>
            {t('calendar.copy_meal.description', { name: meal.recipeName })}
          </DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          onClick={() => {
            setDays(Array.from({ length: 7 }, (_, i) => shiftDay(from, i + 1)));
          }}
        >
          {t('calendar.copy_meal.next_7_days')}
        </Button>
        <Calendar
          mode="multiple"
          className="justify-self-center p-0"
          weekStartsOn={prefs.weekStart === 'sunday' ? 0 : 1}
          defaultMonth={parseISO(shiftDay(from, 1))}
          disabled={parseISO(from)}
          selected={days.map((day) => parseISO(day))}
          onSelect={(selected) => {
            setDays((selected ?? []).map((day) => format(day, 'yyyy-MM-dd')));
          }}
        />
        <p aria-live="polite" className="text-text-2 text-sm">
          {t('calendar.copy_meal.selected', { count: days.length })}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={copyMeals.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              void singleFlight(save);
            }}
            disabled={days.length === 0 || copyMeals.isPending}
          >
            {copyMeals.isPending ? t('common.saving') : t('calendar.copy_meal.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
