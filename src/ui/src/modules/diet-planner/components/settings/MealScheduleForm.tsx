import { zodResolver } from '@hookform/resolvers/zod';
import {
  useMealSchedule,
  useUpdateMealSchedule,
} from '@modules/diet-planner/api/hooks/useMealSchedule';
import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { Banner, Card, CardContent, Button, Input, Label } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { Loader2, Save, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useForm, useFieldArray } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

const MAX_SLOTS = 8;
const MIN_SLOTS = 1;

const DEFAULT_SLOTS: { id: string | null; name: string; defaultTime: string }[] = [
  { id: null, name: '', defaultTime: '' },
];

const mealSlotSchema = z.object({
  id: z.string().nullable(),
  name: z.string().min(1, 'Name is required').max(INPUT_LIMITS.slotNameLength),
  defaultTime: z.string().min(1, 'Time is required'),
});

const mealScheduleSchema = z.object({
  slots: z.array(mealSlotSchema).min(MIN_SLOTS).max(MAX_SLOTS),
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
  const { data: schedule, dataUpdatedAt, isLoading, isError, refetch } = useMealSchedule(personId);
  // When the latest fetch arrived, and up to when fetches are already applied or outdated.
  const receivedAt = useRef(0);
  const settledAt = useRef(0);
  const updateMutation = useUpdateMealSchedule(personId);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isDirty },
  } = useForm<MealScheduleFormData>({
    resolver: zodResolver(mealScheduleSchema),
    defaultValues: {
      slots: DEFAULT_SLOTS,
    },
  });

  const { fields, append, remove } = useFieldArray({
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

  const onSubmit = async (data: MealScheduleFormData) => {
    try {
      await updateMutation.mutateAsync({ slots: data.slots });
    } catch {
      toast.error(t('meal_schedule.save_error'));
      return;
    }
    settledAt.current = receivedAt.current;
    reset(data);
    toast.success(t('meal_schedule.save_success'));
    onSuccess?.();
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
    );
  }

  // A blank form over an unread schedule would replace the saved meal times.
  if (isError && schedule === undefined) {
    return (
      <Banner
        variant="error"
        onRetry={() => {
          void refetch();
        }}
        retryLabel={t('dashboard.retry')}
      >
        {t('meal_form.schedule_error')}
      </Banner>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(onSubmit)(e);
      }}
      className="gap-18px flex flex-col"
    >
      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-3 text-sm font-medium">
            <span>{t('meal_schedule.slot_name')}</span>
            <span>{t('meal_schedule.slot_time')}</span>
            <span />
          </div>

          {fields.map((field, index) => {
            const idxStr = String(index);
            const nameError = errors.slots?.[index]?.name;
            const timeError = errors.slots?.[index]?.defaultTime;

            return (
              <div key={field.id} className="grid grid-cols-[1fr_1fr_auto] items-start gap-3">
                <div>
                  <Label htmlFor={`slot-${idxStr}-name`} className="sr-only">
                    {t('meal_schedule.slot_name')}
                  </Label>
                  <Input
                    id={`slot-${idxStr}-name`}
                    type="text"
                    maxLength={INPUT_LIMITS.slotNameLength}
                    placeholder={t('meal_schedule.slot_name')}
                    // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                    {...register(`slots.${index}.name`)}
                    aria-invalid={!!nameError}
                  />
                  {nameError && (
                    <p role="alert" className="text-destructive mt-1 text-xs">
                      {nameError.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor={`slot-${idxStr}-time`} className="sr-only">
                    {t('meal_schedule.slot_time')}
                  </Label>
                  <Input
                    id={`slot-${idxStr}-time`}
                    type="time"
                    // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                    {...register(`slots.${index}.defaultTime`)}
                    aria-invalid={!!timeError}
                  />
                  {timeError && (
                    <p role="alert" className="text-destructive mt-1 text-xs">
                      {timeError.message}
                    </p>
                  )}
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={fields.length <= MIN_SLOTS}
                  onClick={() => {
                    remove(index);
                  }}
                  aria-label={t('meal_schedule.remove_slot')}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={fields.length >= MAX_SLOTS}
            onClick={() => {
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
