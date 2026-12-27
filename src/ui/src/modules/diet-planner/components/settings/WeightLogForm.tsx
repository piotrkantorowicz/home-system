import { zodResolver } from '@hookform/resolvers/zod';
import { useLogWeightEntry } from '@modules/diet-planner/api/hooks/useWeightEntries';
import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { Button, DatePicker, Input, Label } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { Loader2, Plus } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import { requiredNumber } from './optionalNumber';

const todayIso = () => iso(new Date());

const WEIGHT_RANGE = { min: INPUT_LIMITS.minWeightKg, max: INPUT_LIMITS.maxWeightKg };

const weightSchema = z.object({
  // Picking the chosen day again clears the date to `null`.
  date: z
    .string({ error: 'form_errors.required' })
    .min(1, 'form_errors.required')
    .refine((d) => d <= todayIso(), 'form_errors.date_future'),
  weightKg: requiredNumber(WEIGHT_RANGE, 'weightHistory.weight_range'),
});

type FormInput = z.input<typeof weightSchema>;
type FormData = z.output<typeof weightSchema>;

export interface WeightLogFormProps {
  onSuccess?: () => void;
  defaultDate?: string;
  className?: string;
}

export function WeightLogForm({ onSuccess, defaultDate, className }: WeightLogFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();
  const mutation = useLogWeightEntry();

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(weightSchema),
    defaultValues: {
      date: defaultDate ?? todayIso(),
      weightKg: '' as unknown as number,
    },
  });

  const onSubmit = async (data: FormData) => {
    try {
      await mutation.mutateAsync({ date: data.date, weightKg: data.weightKg });
    } catch {
      toast.error(t('weightHistory.log_error', 'Failed to log weight'));
      return;
    }
    toast.success(t('weightHistory.log_success', 'Weight logged'));
    reset({ date: defaultDate ?? todayIso(), weightKg: '' as unknown as number });
    onSuccess?.();
  };

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(onSubmit)(e);
      }}
      className={className}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <Label id="weight-date-label">{t('weightHistory.form.date', 'Date')}</Label>
          <Controller
            name="date"
            control={control}
            render={({ field }) => (
              <DatePicker
                testId="weight-date-picker"
                labelledBy="weight-date-label"
                describedBy={errors.date && 'weight-date-error'}
                value={field.value}
                onChange={field.onChange}
                placeholder={t('weightHistory.form.date_placeholder', 'Pick a date')}
                className="mt-1"
              />
            )}
          />
          {errors.date && (
            <p id="weight-date-error" role="alert" className="text-destructive text-11-5px mt-1">
              {translateError(t, errors.date)}
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="weight-kg">{t('weightHistory.form.weight_kg', 'Weight (kg)')}</Label>
          <Input
            id="weight-kg"
            type="number"
            step="0.1"
            placeholder="e.g., 75.5"
            {...errorProps('weight-kg', errors.weightKg)}
            className="mt-1"
            {...register('weightKg')}
          />
          {errors.weightKg && (
            <p id="weight-kg-error" role="alert" className="text-destructive text-11-5px mt-1">
              {translateError(t, errors.weightKg, WEIGHT_RANGE)}
            </p>
          )}
        </div>
        <Button type="submit" size="xl" disabled={mutation.isPending}>
          {mutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('common.saving', 'Saving…')}
            </>
          ) : (
            <>
              <Plus className="mr-2 h-4 w-4" />
              {t('weightHistory.form.submit', 'Log weight')}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
