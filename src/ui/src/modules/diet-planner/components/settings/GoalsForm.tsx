import { zodResolver } from '@hookform/resolvers/zod';
import { useGoals, useCreateGoals, useUpdateGoals } from '@modules/diet-planner/api/hooks/useGoals';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  DateInput,
  Input,
  Field,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { Loader2, Save } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import { optionalNumber } from './optionalNumber';
import { useRecheckErrors } from './useRecheckErrors';

// The server's range (PlanStartDateRule), in the user's local days.
const EARLIEST_START = '2000-01-01';
function latestStart(): string {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return iso(date);
}

const CALORIES_REQUIRED = 'goals.calories_required';

const RANGES = {
  dailyCalorieTarget: { min: 0, max: 20000 },
  proteinGrams: { min: 0, max: 1000 },
  carbsGrams: { min: 0, max: 1000 },
  fatGrams: { min: 0, max: 1000 },
  fiberGrams: { min: 0, max: 200 },
};

const goalSchema = z.object({
  dailyCalorieTarget: optionalNumber(RANGES.dailyCalorieTarget).refine(
    (v) => v !== null && v !== undefined,
    CALORIES_REQUIRED,
  ),
  proteinGrams: optionalNumber(RANGES.proteinGrams),
  carbsGrams: optionalNumber(RANGES.carbsGrams),
  fatGrams: optionalNumber(RANGES.fatGrams),
  fiberGrams: optionalNumber(RANGES.fiberGrams),
  planStartDate: z
    .string()
    .min(1, 'goals.plan_start_required')
    .refine(
      (value) => value === '' || (value >= EARLIEST_START && value <= latestStart()),
      'goals.plan_start_range',
    ),
});

type GoalFormInput = z.input<typeof goalSchema>;
type GoalFormData = z.output<typeof goalSchema>;

export interface GoalsFormProps {
  onSuccess?: () => void;
}

const MACRO_FIELDS = [
  {
    id: 'proteinGrams',
    labelKey: 'goals.protein_label',
    phKey: 'goals.protein_placeholder',
    kind: 'min',
  },
  {
    id: 'carbsGrams',
    labelKey: 'goals.carbs_label',
    phKey: 'goals.carbs_placeholder',
    kind: 'limit',
  },
  { id: 'fatGrams', labelKey: 'goals.fat_label', phKey: 'goals.fat_placeholder', kind: 'limit' },
  {
    id: 'fiberGrams',
    labelKey: 'goals.fiber_label',
    phKey: 'goals.fiber_placeholder',
    kind: 'min',
  },
] as const;

export function GoalsForm({ onSuccess }: GoalsFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();
  const goalsQuery = useGoals();
  const goals = goalsQuery.data;
  const createMutation = useCreateGoals();
  const updateMutation = useUpdateGoals();

  const goalsExist = goals !== null && goals !== undefined;
  const saveMutation = goalsExist ? updateMutation : createMutation;

  const {
    register,
    control,
    handleSubmit,
    reset,
    getValues,
    getFieldState,
    trigger,
    formState: { errors, isDirty },
  } = useForm<GoalFormInput, unknown, GoalFormData>({
    resolver: zodResolver(goalSchema),
    defaultValues: {
      dailyCalorieTarget: null,
      proteinGrams: null,
      carbsGrams: null,
      fatGrams: null,
      fiberGrams: null,
      // A new plan starts on the user's local day, not the server's.
      planStartDate: iso(new Date()),
    },
    // A background refetch must not wipe what the user is typing.
    // The error of such an edit stays too; isSubmitted makes it go away once the value is corrected.
    resetOptions: { keepDirtyValues: true, keepErrors: true, keepIsSubmitted: true },
    ...(goals && {
      values: {
        dailyCalorieTarget: goals.dailyCalorieTarget,
        proteinGrams: goals.proteinGrams,
        carbsGrams: goals.carbsGrams,
        fatGrams: goals.fatGrams,
        fiberGrams: goals.fiberGrams,
        planStartDate: goals.planStartDate ?? '',
      },
    }),
  });

  useRecheckErrors(goals, { getValues, getFieldState, trigger });
  useUnsavedInput(isDirty && !saveMutation.isPending);
  const onSubmit = async (data: GoalFormData) => {
    const request = {
      dailyCalorieTarget: data.dailyCalorieTarget ?? null,
      proteinGrams: data.proteinGrams ?? null,
      carbsGrams: data.carbsGrams ?? null,
      fatGrams: data.fatGrams ?? null,
      fiberGrams: data.fiberGrams ?? null,
      planStartDate: data.planStartDate,
    };
    try {
      await saveMutation.mutateAsync(request);
    } catch {
      toast.error(t('goals.save_error'));
      return;
    }
    // Inputs hold strings, so keepDirtyValues would keep the saved field dirty
    // against the refetched number. RHF merges resetOptions into reset(); override.
    reset(data, { keepDirtyValues: false, keepErrors: false, keepIsSubmitted: false });
    toast.success(t('goals.save_success'));
    onSuccess?.();
  };

  // A blank form over goals that were not read would replace them.
  if (loadFailed(goalsQuery) && !goalsQuery.data) return <LoadError queries={[goalsQuery]} />;

  if (goalsQuery.isPending) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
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
        <CardHeader>
          <CardTitle className="text-15px">{t('goals.nutrition_header')}</CardTitle>
          <CardDescription>
            {t('goals.nutrition_desc')} {t('goals.direction_explainer')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <Field
            id="dailyCalorieTarget"
            label={t('goals.calories_label')}
            hint={t('goals.direction_limit')}
            error={translateError(t, errors.dailyCalorieTarget, RANGES.dailyCalorieTarget)}
            className="max-w-xs"
          >
            <Input
              id="dailyCalorieTarget"
              type="number"
              step="1"
              className="tnum"
              placeholder={t('goals.calories_placeholder')}
              {...errorProps('dailyCalorieTarget', errors.dailyCalorieTarget)}
              {...register('dailyCalorieTarget')}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            {MACRO_FIELDS.map((f) => (
              <Field
                key={f.id}
                id={f.id}
                label={t(f.labelKey)}
                hint={t(f.kind === 'limit' ? 'goals.direction_limit' : 'goals.direction_min')}
                error={translateError(t, errors[f.id], RANGES[f.id])}
              >
                <Input
                  id={f.id}
                  type="number"
                  step="0.1"
                  className="tnum"
                  placeholder={t(f.phKey)}
                  {...errorProps(f.id, errors[f.id])}
                  {...register(f.id)}
                />
              </Field>
            ))}
          </div>

          <Field
            id="planStartDate"
            label={t('goals.plan_start_label')}
            hint={t('goals.plan_start_hint')}
            error={translateError(t, errors.planStartDate)}
            className="max-w-xs"
          >
            <Controller
              name="planStartDate"
              control={control}
              render={({ field }) => (
                <DateInput
                  id="planStartDate"
                  min={EARLIEST_START}
                  max={latestStart()}
                  // Not required: native validation would pre-empt the translated messages.
                  // It stays on for the number fields, where only the browser sees unparsable input.
                  {...errorProps('planStartDate', errors.planStartDate)}
                  {...field}
                />
              )}
            />
          </Field>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" size="xl" disabled={saveMutation.isPending || !isDirty}>
          {saveMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('common.saving')}
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              {t('goals.save_btn')}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
