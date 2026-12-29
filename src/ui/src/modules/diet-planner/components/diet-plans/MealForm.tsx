import { useMealSchedule } from '@modules/diet-planner/api/hooks/useMealSchedule';
import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Button } from '@shared/components/ui/Button';
import { DatePicker } from '@shared/components/ui/DatePicker';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@shared/components/ui/Dialog';
import { Input } from '@shared/components/ui/Input';
import { Label } from '@shared/components/ui/Label';
import { useRequestId } from '@shared/hooks/useRequestId';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useStillOnPage } from '../../hooks/useStillOnPage';

import { PrivateRecipeHint } from './PrivateRecipeHint';
import { RecipePicker } from './RecipePicker';

const MIN_SERVINGS = 0.5;

export interface MealAssignee {
  /** Empty string = the caller. */
  value: string;
  name: string;
}

interface MealFormData {
  /** Empty string = the caller. */
  personId: string;
  date: string;
  mealSlotId: string;
  recipeId: string;
  recipeName: string;
  /** As typed: a number would turn "0." into 0 while typing "0.5". */
  servings: string;
  notes: string;
  /** "HH:mm"; empty = the meal slot's time applies. */
  mealTime: string;
}

interface MealFormProps {
  open: boolean;
  onClose: () => void;
  /** `personId` null = the caller. Resolves to whether the meal was saved; the form then closes itself. */
  onSubmit: (
    data: Omit<MealFormData, 'recipeName' | 'personId' | 'mealTime' | 'servings'> & {
      servings: number;
      personId: string | null;
      mealTime: string | null;
      /** The same one when the same meal is saved again after a failure. */
      clientRequestId: string;
    },
  ) => Promise<boolean>;
  /** People the caller may plan for; the picker shows when there is a choice (create only). */
  assignees?: MealAssignee[] | undefined;
  /** Whose plan the meal belongs to — also picks the schedule the slots come from. */
  initialPersonId?: string | undefined;
  initialDate?: string | undefined;
  initialMealSlotId?: string | undefined;
  initialValues?:
    | {
        recipeId: string;
        recipeName: string;
        servings: number;
        notes: string;
        mealSlotId: string;
        date: string;
        mealTime?: string | undefined;
      }
    | undefined;
  /** Replaces the "no meal times" hint; gets the assignee, `''` = the caller. */
  missingSchedule?: ((personId: string) => ReactNode) | undefined;
  mode: 'create' | 'edit';
}

export function MealForm({
  open,
  onClose,
  onSubmit,
  assignees = [],
  initialPersonId = '',
  initialDate,
  initialMealSlotId,
  initialValues,
  mode,
  missingSchedule,
}: MealFormProps) {
  const { t } = useTranslation();
  const singleFlight = useSingleFlight();
  const requestId = useRequestId();
  const watchForm = useStillOnPage();
  // Belongs to this opening of the form: a form that is opened again must not wait for an older save.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [servingsInvalid, setServingsInvalid] = useState(false);
  const [initialForm] = useState<MealFormData>({
    personId: initialPersonId,
    date: initialValues?.date ?? initialDate ?? '',
    mealSlotId: initialValues?.mealSlotId ?? initialMealSlotId ?? '',
    recipeId: initialValues?.recipeId ?? '',
    recipeName: initialValues?.recipeName ?? '',
    servings: String(initialValues?.servings ?? 1),
    notes: initialValues?.notes ?? '',
    mealTime: initialValues?.mealTime ?? '',
  });
  const [form, setForm] = useState(initialForm);
  // The slot belongs to the target person's schedule, not the caller's.
  const scheduleQuery = useMealSchedule(form.personId || undefined);
  const schedule = scheduleQuery.data;
  const slots = schedule?.slots ?? [];

  const save = async () => {
    const isStillOpen = watchForm();
    setIsSubmitting(true);
    const meal = {
      personId: form.personId || null,
      date: form.date,
      mealSlotId: form.mealSlotId,
      recipeId: form.recipeId,
      servings: Number(form.servings),
      notes: form.notes,
      mealTime: form.mealTime || null,
    };
    const saved = await onSubmit({
      ...meal,
      clientRequestId: requestId.idFor(JSON.stringify(meal)),
    }).finally(() => {
      setIsSubmitting(false);
    });
    // Closed meanwhile, and perhaps opened again for another meal: that one stays.
    if (saved && isStillOpen()) onClose();
  };

  const handleSubmit = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!form.recipeId || !form.date || !form.mealSlotId) return;
    void singleFlight(save);
  };

  const isValid = !!form.recipeId && !!form.date && !!form.mealSlotId;

  return (
    <Dialog
      open={open}
      unsaved={JSON.stringify(form) !== JSON.stringify(initialForm) && !isSubmitting}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? t('meal_form.add_title') : t('meal_form.edit_title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {mode === 'create' ? t('meal_form.add_title') : t('meal_form.edit_title')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'create' && assignees.length > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor="meal-person">{t('meal_form.person_label')}</Label>
              <select
                id="meal-person"
                value={form.personId}
                onChange={(e) => {
                  setForm((f) => ({ ...f, personId: e.target.value, mealSlotId: '' }));
                }}
                className="border-input bg-background text-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11"
              >
                {assignees.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {loadFailed(scheduleQuery) ? (
            <LoadError queries={[scheduleQuery]} title={t('meal_schedule.title')} />
          ) : scheduleQuery.isPending ? (
            <p role="status" className="text-muted-foreground text-sm">
              {t('common.loading')}
            </p>
          ) : slots.length === 0 ? (
            (missingSchedule?.(form.personId) ?? (
              <p className="text-muted-foreground text-sm">
                {t('meal_form.schedule_required')}{' '}
                <Link
                  className="text-primary underline"
                  to="/diet-planner/profile?section=meal-schedule"
                >
                  {t('meal_form.configure_schedule')}
                </Link>
              </p>
            ))
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label id="meal-date-label">{t('meal_form.date_label')}</Label>
              <DatePicker
                labelledBy="meal-date-label"
                value={form.date || null}
                onChange={(v) => {
                  setForm((f) => ({ ...f, date: v ?? '' }));
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="meal-type">{t('meal_form.meal_type_label')}</Label>
              <select
                id="meal-type"
                value={form.mealSlotId}
                onChange={(e) => {
                  setForm((f) => ({ ...f, mealSlotId: e.target.value }));
                }}
                className="border-input bg-background text-foreground focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-sm transition-colors focus-visible:ring-2 focus-visible:outline-none max-md:min-h-11"
              >
                <option value="">—</option>
                {slots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="meal-time">{t('meal_form.time_label')}</Label>
            <div className="flex gap-2">
              <Input
                id="meal-time"
                type="time"
                aria-describedby="meal-time-hint"
                value={form.mealTime}
                onChange={(e) => {
                  setForm((f) => ({ ...f, mealTime: e.target.value }));
                }}
              />
              {form.mealTime && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setForm((f) => ({ ...f, mealTime: '' }));
                  }}
                >
                  {t('meal_form.clear_time')}
                </Button>
              )}
            </div>
            <p id="meal-time-hint" className="text-muted-foreground text-xs">
              {t('meal_form.time_hint')}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="recipe-search">{t('meal_form.recipe_label')}</Label>
            <RecipePicker
              id="recipe-search"
              listLabel={t('meal_form.recipe_label')}
              placeholder={t('meal_form.recipe_placeholder')}
              value={{ id: form.recipeId, name: form.recipeName }}
              onChange={(recipe) => {
                setForm((f) => ({ ...f, recipeId: recipe.id, recipeName: recipe.name }));
              }}
            />
            {/* Always there: a live region that mounts together with its text may stay silent. */}
            <div aria-live="polite">
              {form.personId && form.recipeId && (
                <PrivateRecipeHint
                  key={form.recipeId}
                  recipeId={form.recipeId}
                  onFocusLost={() => {
                    // The next field; focusing the recipe would open its list.
                    document.getElementById('servings')?.focus();
                  }}
                />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="servings">{t('meal_form.servings_label')}</Label>
            <Input
              id="servings"
              type="number"
              required
              min={MIN_SERVINGS}
              max={INPUT_LIMITS.maxMealServings}
              step="any"
              value={form.servings}
              aria-invalid={servingsInvalid}
              aria-describedby={servingsInvalid ? 'servings-error' : undefined}
              onChange={(e) => {
                setServingsInvalid(false);
                setForm((f) => ({ ...f, servings: e.target.value }));
              }}
              // The browser checks the range on submit; its bubble is replaced by our message.
              onInvalid={(e) => {
                e.preventDefault();
                setServingsInvalid(true);
                e.currentTarget.focus();
              }}
            />
            {servingsInvalid && (
              <p id="servings-error" role="alert" className="text-destructive text-sm">
                {t('meal_form.servings_range', {
                  min: MIN_SERVINGS,
                  max: INPUT_LIMITS.maxMealServings,
                })}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="notes">{t('meal_form.notes_label')}</Label>
            <Input
              id="notes"
              placeholder={t('meal_form.notes_placeholder')}
              value={form.notes}
              onChange={(e) => {
                setForm((f) => ({ ...f, notes: e.target.value }));
              }}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isSubmitting}>
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!isValid || isSubmitting}>
              {isSubmitting
                ? t('common.saving')
                : mode === 'create'
                  ? t('meal_form.add_btn')
                  : t('meal_form.save_btn')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
