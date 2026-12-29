import { useCopyMeals, useMeals } from '@modules/diet-planner/api/hooks/useMeals';
import {
  canCopy,
  isPlanned,
  mealCopy,
  shiftDay,
  weekCopyKey,
  type WeekCopyMeal,
} from '@modules/diet-planner/utils/copyMeals';
import { sevenDays } from '@modules/diet-planner/utils/week';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Button, Card } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useRequestIds } from '@shared/hooks/useRequestIds';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { focusHeadingWhenGone } from '@shared/lib/focusHeadingWhenGone';
import { useIsMutating } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface CopyPreviousWeekProps {
  /** First day of the empty week. */
  weekStart: Date;
  /** Whose plan is shown; `undefined` = the caller's. */
  personId: string | undefined;
  /**
   * Gets every meal of a copy twice: as missing when it starts, in case the page is closed before it
   * ends, and with what is known once it has finished, also when every answer was lost.
   */
  onCopied: (meals: WeekCopyMeal[], unfinished: boolean) => void;
}

/** Fills an empty week with the meals of the week before. Nothing when that one is empty too. */
export function CopyPreviousWeek({ weekStart, personId, onCopied }: CopyPreviousWeekProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const singleFlight = useSingleFlight();
  const requestIds = useRequestIds();
  const source = sevenDays(weekStart, -7);
  const copyKey = weekCopyKey(sevenDays(weekStart).from, personId);
  const copyMeals = useCopyMeals(copyKey);
  // Not `copyMeals.isPending`: another view or week and back gives a new component meanwhile.
  const copying = useIsMutating({ mutationKey: copyKey }) > 0;
  const previous = useMeals({
    ...source,
    ...(personId === undefined ? {} : { personId }),
  });

  if (loadFailed(previous))
    return (
      <LoadError queries={[previous]} title={t('calendar.copy_week.title')} className="mb-4" />
    );
  if (!previous.data || previous.isPlaceholderData) return null;

  const meals = previous.data.filter(canCopy);
  const leftOut = previous.data.filter((meal) => isPlanned(meal) && !meal.recipeAvailable);
  const hidden = leftOut.filter((meal) => meal.recipeHidden).length;
  const deleted = leftOut.filter((meal) => meal.recipeDeleted && !meal.recipeHidden).length;
  const unavailable = leftOut.length - hidden - deleted;
  if (meals.length === 0) return null;

  const copy = async () => {
    const copies = meals.map((meal) => {
      const request = mealCopy(meal, shiftDay(meal.date, 7), personId);
      // With the meal's own id: two equal meals of a day are two copies.
      const signature = JSON.stringify([meal.id, request]);
      return { meal, body: { ...request, clientRequestId: requestIds.idFor(signature) } };
    });
    const report = (
      isCopied: (body: (typeof copies)[number]['body']) => boolean,
      unfinished: boolean,
    ) => {
      onCopied(
        copies.map(({ meal, body }) => ({
          id: meal.id,
          date: body.date,
          mealSlotId: meal.mealSlotId,
          slotName: meal.mealSlotName,
          recipeId: meal.recipeId,
          recipeName: meal.recipeName,
          copied: isCopied(body),
        })),
        unfinished,
      );
    };
    report(() => false, true);
    const { copied, failed, error } = await copyMeals.mutateAsync(copies.map(({ body }) => body));
    // Until then every meal is sent again, also those that were copied.
    if (failed.length === 0) requestIds.reset();
    if (failed.length === 0) toast.success(t('calendar.copy_week.success', { count: copied }));
    else
      toast.error(
        copied === 0
          ? t(saveErrorKey(error, 'calendar.copy_week.error'))
          : t('calendar.copy_week.partial', { copied, total: meals.length }),
      );
    report((body) => !failed.includes(body), false);
  };

  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{t('calendar.copy_week.title')}</p>
        {hidden > 0 && (
          <p className="text-text-2">{t('calendar.copy_week.left_out', { count: hidden })}</p>
        )}
        {deleted > 0 && (
          <p className="text-text-2">
            {t('calendar.copy_week.left_out_deleted', { count: deleted })}
          </p>
        )}
        {unavailable > 0 && (
          <p className="text-text-2">
            {t('calendar.copy_week.left_out_unavailable', { count: unavailable })}
          </p>
        )}
      </div>
      <Button
        // The offer goes once the week has meals, which can be after the copy gave up on an answer.
        ref={focusHeadingWhenGone}
        variant="outline"
        className="gap-2 aria-disabled:pointer-events-none aria-disabled:opacity-50 max-md:min-h-11"
        // Not `disabled`, which drops keyboard focus; a second press is ignored anyway.
        aria-disabled={copying}
        onClick={() => {
          if (!copying) void singleFlight(copy);
        }}
      >
        <Copy className="size-4" />
        {t('calendar.copy_week.button', { count: meals.length })}
      </Button>
    </Card>
  );
}
