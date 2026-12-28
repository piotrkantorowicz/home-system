import { zodResolver } from '@hookform/resolvers/zod';
import { useLogWeightEntry } from '@modules/diet-planner/api/hooks/useWeightEntries';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { weightField } from '@modules/diet-planner/utils/weightField';
import { Button, DatePicker, Input, Label } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences, type Preferences } from '@shared/hooks/usePreferences';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { Loader2, Plus } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import { requiredNumber } from './optionalNumber';

const todayIso = () => iso(new Date());

const weightSchema = (range: { min: number; max: number }) =>
  z.object({
    // Picking the chosen day again clears the date to `null`.
    date: z
      .string({ error: 'form_errors.required' })
      .min(1, 'form_errors.required')
      .refine((d) => d <= todayIso(), 'form_errors.date_future'),
    /** In the chosen unit. */
    weight: requiredNumber(range, 'weightHistory.weight_range'),
  });

type FormInput = z.input<ReturnType<typeof weightSchema>>;
type FormData = z.output<ReturnType<typeof weightSchema>>;

export interface WeightLogFormProps {
  onSuccess?: () => void;
  defaultDate?: string;
  className?: string;
}

export function WeightLogForm(props: WeightLogFormProps) {
  const { prefs } = usePreferences();
  // A new unit starts a new form: a number typed in the old one would change its meaning.
  return <WeightLogFields key={prefs.weightUnit} unit={prefs.weightUnit} {...props} />;
}

function WeightLogFields({
  unit,
  onSuccess,
  defaultDate,
  className,
}: WeightLogFormProps & { unit: Preferences['weightUnit'] }) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();
  const mutation = useLogWeightEntry();
  const fmt = useFormat();
  const field = weightField(unit);
  const oneDecimal = (value: number) => fmt.number(value, { max: 1 });

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isDirty },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(weightSchema(field.range)),
    defaultValues: {
      date: defaultDate ?? todayIso(),
      weight: '' as unknown as number,
    },
  });
  useUnsavedInput(isDirty && !mutation.isPending);

  const onSubmit = async (data: FormData) => {
    try {
      await mutation.mutateAsync({ date: data.date, weightKg: field.toKg(data.weight) });
    } catch {
      toast.error(t('weightHistory.log_error', 'Failed to log weight'));
      return;
    }
    toast.success(t('weightHistory.log_success', 'Weight logged'));
    reset({ date: defaultDate ?? todayIso(), weight: '' as unknown as number });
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
            render={({ field: date }) => (
              <DatePicker
                testId="weight-date-picker"
                labelledBy="weight-date-label"
                describedBy={errors.date && 'weight-date-error'}
                value={date.value}
                onChange={date.onChange}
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
          <Label htmlFor="weight-value">{t('weightHistory.form.weight', { unit })}</Label>
          <Input
            id="weight-value"
            type="number"
            step="0.1"
            placeholder={oneDecimal(field.toField(75.5))}
            {...errorProps('weight-value', errors.weight)}
            className="mt-1"
            {...register('weight')}
          />
          {errors.weight && (
            <p id="weight-value-error" role="alert" className="text-destructive text-11-5px mt-1">
              {translateError(t, errors.weight, {
                min: oneDecimal(field.range.min),
                max: oneDecimal(field.range.max),
                unit,
              })}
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
