import { zodResolver } from '@hookform/resolvers/zod';
import {
  useMealSchedule,
  useUpdateMealSchedule,
} from '@modules/diet-planner/api/hooks/useMealSchedule';
import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import { Banner, Card, CardContent, Button, Input, Label } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { Loader2, Save, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm, useFieldArray } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { slotsInUse } from '../../utils/slotsInUse';
import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

const MAX_SLOTS = 8;
const MIN_SLOTS = 1;

const DEFAULT_SLOTS: { id: string | null; name: string; defaultTime: string }[] = [
  { id: null, name: '', defaultTime: '' },
];

const mealSlotSchema = z.object({
  id: z.string().nullable(),
  name: z
    .string()
    .trim()
    .min(1, 'form_errors.required')
    .max(INPUT_LIMITS.slotNameLength, 'form_errors.too_long'),
  defaultTime: z.string().min(1, 'form_errors.required'),
});

const mealScheduleSchema = z.object({
  // A slot put back after a refused removal can take the list over the limit.
  slots: z.array(mealSlotSchema).min(MIN_SLOTS).max(MAX_SLOTS, 'meal_schedule.too_many_slots'),
});

type MealScheduleFormData = z.infer<typeof mealScheduleSchema>;

export interface MealScheduleFormProps {
  /** Whose meal times; absent = the caller's. Key the form by it so no edit carries over. */
  personId?: string;
  onSuccess?: () => void;
}

export function MealScheduleForm({ personId, onSuccess }: MealScheduleFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();
  const scheduleQuery = useMealSchedule(personId);
  const { data: schedule, dataUpdatedAt } = scheduleQuery;
  // When the latest fetch arrived, and up to when fetches are already applied or outdated.
  const receivedAt = useRef(0);
  const settledAt = useRef(0);
  const updateMutation = useUpdateMealSchedule(personId);
  // The slots the last save could not remove. It explains why they are back, until the next edit.
  const [slotsKept, setSlotsKept] = useState<string[]>([]);

  const {
    register,
    handleSubmit,
    control,
    reset,
    getValues,
    formState: { errors, isDirty },
  } = useForm<MealScheduleFormData>({
    resolver: zodResolver(mealScheduleSchema),
    defaultValues: {
      slots: DEFAULT_SLOTS,
    },
  });

  const { fields, append, insert, remove } = useFieldArray({
    control,
    name: 'slots',
  });

  useEffect(() => {
    // An edit in progress wins over a background refetch. All or nothing: merging the server's
    // slots field by field would mix up rows the user added or removed.
    receivedAt.current = dataUpdatedAt;
    // Each fetch applies once: saving makes the form clean, and the cache still holds the
    // schedule from before the save until the reload arrives.
    if (isDirty || dataUpdatedAt <= settledAt.current) return;
    if (schedule && schedule.slots.length > 0) {
      settledAt.current = dataUpdatedAt;
      reset({
        slots: schedule.slots
          .toSorted((a, b) => Number(a.sortOrder) - Number(b.sortOrder))
          .map((slot) => ({ id: slot.id, name: slot.name, defaultTime: slot.defaultTime })),
      });
    }
  }, [schedule, dataUpdatedAt, isDirty, reset]);

  /** Puts the refused removals back where they were, leaving every other edit, and returns their names. */
  const restoreSlots = (ids: string[]) => {
    const saved = (schedule?.slots ?? []).toSorted(
      (a, b) => Number(a.sortOrder) - Number(b.sortOrder),
    );
    const order = getValues('slots').map((slot) => slot.id);
    const names: string[] = [];
    saved.forEach(({ id, name, defaultTime }, position) => {
      if (!ids.includes(id)) return;
      // Not its saved index: an earlier slot may be removed for good.
      const earlier = saved.slice(0, position).map((slot) => slot.id);
      const index = order.findLastIndex((kept) => kept !== null && earlier.includes(kept)) + 1;
      insert(index, { id, name, defaultTime }, { shouldFocus: false });
      order.splice(index, 0, id);
      names.push(name);
    });
    return names;
  };

  useUnsavedInput(isDirty && !updateMutation.isPending);
  const onSubmit = async (data: MealScheduleFormData) => {
    try {
      await updateMutation.mutateAsync({ slots: data.slots });
    } catch (error) {
      const names = restoreSlots(slotsInUse(error));
      if (names.length > 0) setSlotsKept(names);
      else toast.error(t(saveErrorKey(error, 'meal_schedule.save_error')));
      return;
    }
    settledAt.current = receivedAt.current;
    reset(data);
    toast.success(t('meal_schedule.save_success'));
    onSuccess?.();
  };

  // A blank form over an unread schedule would replace the saved meal times.
  if (loadFailed(scheduleQuery) && !scheduleQuery.data)
    return <LoadError queries={[scheduleQuery]} title={t('meal_schedule.title')} />;

  if (scheduleQuery.isPending) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        setSlotsKept([]);
        void handleSubmit(onSubmit)(e);
      }}
      onChange={() => {
        setSlotsKept([]);
      }}
      className="gap-18px flex flex-col"
    >
      <Card>
        <CardContent className="space-y-4 pt-6">
          {slotsKept.length > 0 && (
            <Banner variant="error">
              {t('meal_schedule.slots_in_use', {
                count: slotsKept.length,
                slots: slotsKept.join(', '),
              })}
            </Banner>
          )}

          <div
            aria-hidden="true"
            className="hidden grid-cols-[1fr_1fr_auto] gap-3 text-sm font-medium sm:grid"
          >
            <span>{t('meal_schedule.slot_name')}</span>
            <span>{t('meal_schedule.slot_time')}</span>
            <span />
          </div>

          {fields.map((field, index) => {
            const idxStr = String(index);
            const nameError = errors.slots?.[index]?.name;
            const timeError = errors.slots?.[index]?.defaultTime;

            return (
              // On a phone the name takes a row of its own, or only its first letters would show.
              <div
                key={field.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 sm:grid-cols-[1fr_1fr_auto]"
              >
                <div className="max-sm:col-span-2">
                  <Label htmlFor={`slot-${idxStr}-name`} className="sm:sr-only">
                    {t('meal_schedule.slot_name')}
                  </Label>
                  <Input
                    id={`slot-${idxStr}-name`}
                    type="text"
                    maxLength={INPUT_LIMITS.slotNameLength}
                    placeholder={t('meal_schedule.slot_name')}
                    // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                    {...register(`slots.${index}.name`)}
                    {...errorProps(`slot-${idxStr}-name`, nameError)}
                  />
                  {nameError && (
                    <p
                      id={`slot-${idxStr}-name-error`}
                      role="alert"
                      className="text-destructive mt-1 text-xs"
                    >
                      {translateError(t, nameError, { max: INPUT_LIMITS.slotNameLength })}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor={`slot-${idxStr}-time`} className="sm:sr-only">
                    {t('meal_schedule.slot_time')}
                  </Label>
                  <Input
                    id={`slot-${idxStr}-time`}
                    type="time"
                    // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                    {...register(`slots.${index}.defaultTime`)}
                    {...errorProps(`slot-${idxStr}-time`, timeError)}
                  />
                  {timeError && (
                    <p
                      id={`slot-${idxStr}-time-error`}
                      role="alert"
                      className="text-destructive mt-1 text-xs"
                    >
                      {translateError(t, timeError)}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  // Beside the time, which has its label above it and may have an error below.
                  className={timeError ? 'max-sm:self-center' : 'max-sm:self-end'}
                  disabled={fields.length <= MIN_SLOTS}
                  onClick={() => {
                    setSlotsKept([]);
                    remove(index);
                  }}
                  aria-label={t('meal_schedule.remove_slot')}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}

          {errors.slots?.root && (
            <p role="alert" className="text-destructive text-xs">
              {translateError(t, errors.slots.root, { max: MAX_SLOTS })}
            </p>
          )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={fields.length >= MAX_SLOTS}
            onClick={() => {
              setSlotsKept([]);
              append({ id: null, name: '', defaultTime: '12:00' });
            }}
            className="mt-2"
          >
            <Plus className="mr-2 h-4 w-4" />
            {t('meal_schedule.add_slot')}
          </Button>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" size="xl" disabled={updateMutation.isPending || !isDirty}>
          {updateMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('common.saving')}
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              {t('meal_schedule.save_btn')}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
