import { useCopyMeals, useMeals } from '@modules/diet-planner/api/hooks/useMeals';
import { mealCopy, shiftDay } from '@modules/diet-planner/utils/copyMeals';
import { sevenDays } from '@modules/diet-planner/utils/week';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Button, Card } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface CopyPreviousWeekProps {
  /** First day of the empty week. */
  weekStart: Date;
  /** Whose plan is shown; `undefined` = the caller's. */
  personId: string | undefined;
  /** The week has meals now, so this offer is gone and the focus needs another place. */
  onCopied: () => void;
}

/** Fills an empty week with the meals of the week before. Nothing when that one is empty too. */
export function CopyPreviousWeek({ weekStart, personId, onCopied }: CopyPreviousWeekProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const singleFlight = useSingleFlight();
  const copyMeals = useCopyMeals();
  const previous = useMeals({
    ...sevenDays(weekStart, -7),
    ...(personId === undefined ? {} : { personId }),
  });

  if (loadFailed(previous))
    return (
      <LoadError queries={[previous]} title={t('calendar.copy_week.title')} className="mb-4" />
    );
  if (!previous.data || previous.isPlaceholderData) return null;

  // Nobody can plan another person's private recipe.
  const meals = previous.data.filter((meal) => !meal.recipeHidden);
  const leftOut = previous.data.length - meals.length;
  if (meals.length === 0) return null;

  const copy = async () => {
    const { copied, failed, error } = await copyMeals.mutateAsync(
      meals.map((meal) => mealCopy(meal, shiftDay(meal.date, 7), personId)),
    );
    if (failed.length === 0) toast.success(t('calendar.copy_week.success', { count: copied }));
    else
      toast.error(
        copied === 0
          ? t(saveErrorKey(error, 'calendar.copy_week.error'))
          : t('calendar.copy_week.partial', { copied, total: meals.length }),
      );
    if (copied > 0) onCopied();
  };

  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{t('calendar.copy_week.title')}</p>
        {leftOut > 0 && (
          <p className="text-text-2">{t('calendar.copy_week.left_out', { count: leftOut })}</p>
        )}
      </div>
      <Button
        variant="outline"
        className="gap-2 aria-disabled:pointer-events-none aria-disabled:opacity-50 max-md:min-h-11"
        // Not `disabled`, which drops keyboard focus; a second press is ignored anyway.
        aria-disabled={copyMeals.isPending}
        onClick={() => {
          void singleFlight(copy);
        }}
      >
        <Copy className="size-4" />
        {t('calendar.copy_week.button', { count: meals.length })}
      </Button>
    </Card>
  );
}
