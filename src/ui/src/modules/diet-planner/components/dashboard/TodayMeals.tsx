import {
  useCompleteMeal,
  useResetMeal,
  type MealEntryDto,
} from '@modules/diet-planner/api/hooks/useMeals';
import { isConsumed } from '@modules/diet-planner/utils/consumedNutrition';
import { isPlanned } from '@modules/diet-planner/utils/copyMeals';
import { eatenName, isReplaced } from '@modules/diet-planner/utils/eatenMeal';
import { saveErrorKey } from '@shared/api/httpError';
import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Skeleton,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { goalStatus } from '@shared/lib/format';
import { cn } from '@shared/lib/utils';
import { Check, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { DeleteMealDialog } from '../diet-plans/DeleteMealDialog';
import { SnackDialog } from '../diet-plans/SnackDialog';
import { MealThumbnail } from '../recipes/MealThumbnail';

import type { TFunction } from 'i18next';

interface TodayMealsProps {
  meals: MealEntryDto[];
  /** Daily calorie target; `null` when no goal is set. */
  target: number | null;
  loading: boolean;
  /** Whether the caller may add meals. */
  canPlan?: boolean;
  /** Whether the caller may mark meals as eaten. */
  canLog?: boolean;
  onAddMeal: () => void;
}

const UNDO_WINDOW_MS = 6000;

/**
 * The slot's name, marked as a snack. A slot that is itself called so, in either language, is only
 * the word in the app's language: the plan import names its slots in English for everybody.
 */
function snackSlot(slot: string, t: TFunction): string {
  const name = slot.trim().toLowerCase();
  return ['en', 'pl'].some((lng) => t('snack_form.word', { lng }).toLowerCase() === name)
    ? t('snack_form.word')
    : t('snack_form.slot', { slot });
}

function mealTime(meal: MealEntryDto): string {
  return (meal.mealTime ?? meal.mealSlotDefaultTime).slice(0, 5);
}

/** Every slot of today as a row with a check toggle; the next uneaten meal is emphasised. Never struck through. */
export function TodayMeals({
  meals,
  target,
  loading,
  canPlan = true,
  canLog = true,
  onAddMeal,
}: TodayMealsProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const complete = useCompleteMeal();
  const reset = useResetMeal();
  const pendingIds = useRef(new Set<string>());
  const [pending, setPending] = useState(new Set<string>());
  const latestMeals = useRef(meals);
  useEffect(() => {
    latestMeals.current = meals;
  });
  const [editingSnack, setEditingSnack] = useState<MealEntryDto | null>(null);
  const [deletingSnack, setDeletingSnack] = useState<MealEntryDto | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const ordered = meals.toSorted(
    (a, b) =>
      mealTime(a).localeCompare(mealTime(b)) ||
      Number(a.mealSlotSortOrder) - Number(b.mealSlotSortOrder),
  );
  const next = ordered.find((meal) => !isConsumed(meal));
  // A snack was never planned, so it is not a meal of the plan that got eaten.
  const plannedMeals = ordered.filter(isPlanned);
  const eatenCount = plannedMeals.filter(isConsumed).length;
  const planned = ordered.reduce((sum, meal) => sum + Number(meal.plannedCalories), 0);
  const plannedStatus = goalStatus(planned, target, 'limit');

  const markEaten = async (meal: MealEntryDto, refocus: boolean) => {
    if (pendingIds.current.has(meal.id)) return;
    pendingIds.current.add(meal.id);
    setPending(new Set(pendingIds.current));
    let completed = false;
    try {
      await complete.mutateAsync(meal.id);
      completed = true;
    } catch (error) {
      toast.error(t(saveErrorKey(error, 'dashboard.meal_mark_error')));
    }
    pendingIds.current.delete(meal.id);
    setPending(new Set(pendingIds.current));
    if (!completed) return;

    let available = true;
    const closeUndoWindow = setTimeout(() => {
      available = false;
    }, UNDO_WINDOW_MS);
    toast.success(t('dashboard.meal_marked_eaten'), {
      duration: UNDO_WINDOW_MS,
      action: {
        label: t('hydration.undo'),
        onClick: () => {
          const current = latestMeals.current.find((entry) => entry.id === meal.id);
          if (
            !available ||
            current?.status !== 'Done' ||
            current.recipeId !== meal.recipeId ||
            current.servings !== meal.servings
          )
            return;
          available = false;
          clearTimeout(closeUndoWindow);
          reset.mutate(meal.id, {
            onError: (error) => {
              toast.error(t(saveErrorKey(error, 'calendar.meal_action_error.reset')));
            },
          });
        },
      },
    });
    // The primary button disappears once its meal is eaten; keep keyboard focus on the list.
    if (refocus) heading.current?.focus();
  };

  const unmark = (meal: MealEntryDto) => {
    if (pendingIds.current.has(meal.id)) return;
    pendingIds.current.add(meal.id);
    setPending(new Set(pendingIds.current));
    reset.mutate(meal.id, {
      onError: (error) => {
        toast.error(t(saveErrorKey(error, 'calendar.meal_action_error.reset')));
      },
      onSettled: () => {
        pendingIds.current.delete(meal.id);
        setPending(new Set(pendingIds.current));
      },
    });
  };

  return (
    <Card className="@container flex min-w-0 flex-col gap-3 p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">
          {t('dashboard.meals_title')}
        </h2>
        {plannedMeals.length > 0 && (
          <span className="text-text-2 text-sm">
            {t('dashboard.meals_eaten_count', { eaten: eatenCount, total: plannedMeals.length })}
          </span>
        )}
        <Link
          to="/diet-planner/calendar"
          className="text-primary inline-flex min-h-11 items-center text-sm font-semibold"
        >
          {t('dashboard.full_plan')}
        </Link>
      </div>
      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : ordered.length === 0 ? (
        <div className="flex flex-col items-start gap-4">
          <p className="text-text-2 text-sm">{t('dashboard.no_meals')}</p>
          {canPlan && (
            <Button variant="outline" onClick={onAddMeal}>
              {t('dashboard.plan_meal')}
            </Button>
          )}
        </div>
      ) : (
        <>
          <ul>
            {ordered.map((meal) => {
              const consumed = isConsumed(meal);
              const isNext = meal.id === next?.id;
              const name =
                meal.actualRecipe?.name ?? meal.recipeName ?? eatenName(meal, fmt.exactQuantity);
              const isSnack = !isPlanned(meal);
              const modified = meal.status === 'Modified';
              const mark = (
                <span
                  className={cn(
                    'grid size-7 place-items-center rounded-full border-2',
                    consumed
                      ? 'bg-series-2 border-series-2 text-highlight-ink'
                      : isNext
                        ? 'border-primary'
                        : 'border-input',
                  )}
                >
                  {consumed && <Check className="size-4" strokeWidth={3} />}
                </span>
              );
              return (
                <li
                  key={meal.id}
                  className={cn(
                    'grid min-w-0 grid-cols-[2.5rem_3rem_minmax(0,1fr)_auto] items-center gap-x-2 border-t py-2.5 first:border-t-0 sm:gap-x-3',
                    isNext && 'bg-accent -mx-2 rounded-xl border-t-0 px-2',
                    // Room for the button beside the name; in a narrower card it stands below it.
                    isNext && canLog && '@2xl:grid-cols-[2.5rem_3rem_minmax(0,1fr)_auto_auto]',
                  )}
                >
                  <time
                    className={cn(
                      'text-text-2 tnum text-sm',
                      isNext && 'text-primary font-semibold',
                    )}
                  >
                    {mealTime(meal)}
                  </time>
                  {/* The highlighted row has the placeholder's own colour. */}
                  <MealThumbnail
                    meal={meal}
                    className={cn('size-12 rounded-lg', isNext && 'bg-card')}
                  />
                  <div className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <div className="min-w-0">
                      <p
                        className={cn(
                          'text-text-2 text-xs',
                          isNext && 'text-primary font-semibold',
                        )}
                      >
                        {isNext
                          ? t('dashboard.meal_slot_next', { slot: meal.mealSlotName })
                          : isSnack
                            ? snackSlot(meal.mealSlotName, t)
                            : meal.mealSlotName}
                      </p>
                      <h3 className="text-sm font-semibold break-words">
                        {eatenName(meal, fmt.exactQuantity)}
                      </h3>
                      {isReplaced(meal) && meal.recipeName !== null && (
                        <p className="text-text-2 text-xs break-words">
                          {t('calendar.planned_meal', { name: meal.recipeName })}
                        </p>
                      )}
                      {isNext && (
                        <p className="text-text-2 mt-0.5 text-xs">
                          {t('dashboard.meal_macros', {
                            kcal: fmt.energy(Number(meal.calories)),
                            protein: fmt.grams(Number(meal.protein)),
                            carbs: fmt.grams(Number(meal.carbs)),
                            fat: fmt.grams(Number(meal.fat)),
                          })}
                        </p>
                      )}
                    </div>
                    {/* The next meal has its calories in the macro line. */}
                    {!isNext && (
                      <span className="numeral text-text-2 shrink-0 text-sm">
                        {fmt.energy(Number(meal.calories))}
                      </span>
                    )}
                  </div>
                  {isNext && canLog ? (
                    <Button
                      className="col-start-3 row-start-2 mt-2 justify-self-start max-sm:hidden @2xl:col-start-4 @2xl:row-start-1 @2xl:mt-0"
                      disabled={pending.has(meal.id)}
                      onClick={() => {
                        void markEaten(meal, true);
                      }}
                    >
                      {t('dashboard.mark_eaten')}
                    </Button>
                  ) : null}
                  <div
                    className={cn(
                      'col-start-4 row-start-1 max-sm:-mr-2',
                      isNext && canLog && '@2xl:col-start-5',
                    )}
                  >
                    {canLog && isSnack ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={t('calendar.meal_actions.menu_for', { name })}
                            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring grid size-11 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
                          >
                            <Ellipsis className="size-5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => {
                              setEditingSnack(meal);
                            }}
                          >
                            <Pencil />
                            {t('common.edit')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setDeletingSnack(meal);
                            }}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 />
                            {t('common.delete')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : canLog ? (
                      <button
                        type="button"
                        aria-pressed={consumed}
                        aria-label={t(consumed ? 'dashboard.meal_unmark' : 'dashboard.meal_mark', {
                          name,
                        })}
                        title={modified ? t('dashboard.meal_modified_hint') : undefined}
                        disabled={pending.has(meal.id) || modified}
                        onClick={() => {
                          if (consumed) unmark(meal);
                          else void markEaten(meal, false);
                        }}
                        className="focus-visible:ring-ring grid size-11 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
                      >
                        {mark}
                      </button>
                    ) : (
                      <span
                        role="img"
                        aria-label={t(
                          `calendar.meal_status.${modified && !isSnack ? 'modified' : consumed ? 'done' : 'planned'}`,
                        )}
                        className="grid size-11 shrink-0 place-items-center"
                      >
                        {mark}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {plannedMeals.length > 0 && (
            <p className="text-text-2 border-t pt-3 text-sm">
              {target === null || plannedStatus.state === 'none'
                ? t('dashboard.planned_footer', { kcal: fmt.energy(planned) })
                : t('dashboard.planned_footer_vs_target', {
                    kcal: fmt.energy(planned),
                    status: t(`dashboard.planned_${plannedStatus.state}`, {
                      kcal: fmt.energy(Math.abs(plannedStatus.diff)),
                    }),
                  })}
            </p>
          )}
        </>
      )}
      {editingSnack !== null && (
        <SnackDialog
          snack={editingSnack}
          fallbackFocus={heading}
          onClose={() => {
            setEditingSnack(null);
          }}
        />
      )}
      {/* Closed meanwhile, and perhaps opened again for another snack: that one stays. */}
      {deletingSnack !== null && (
        <DeleteMealDialog
          key={deletingSnack.id}
          meal={deletingSnack}
          fallbackFocus={heading}
          onClose={() => {
            setDeletingSnack((current) => (current?.id === deletingSnack.id ? null : current));
          }}
        />
      )}
    </Card>
  );
}
