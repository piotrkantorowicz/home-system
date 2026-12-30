import { zodResolver } from '@hookform/resolvers/zod';
import {
  useDietReminderSettings,
  useUpdateDietReminderSettings,
} from '@modules/diet-planner/api/hooks/useDietReminderSettings';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Banner,
  Card,
  CardContent,
  Button,
  Input,
  Label,
  Checkbox,
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { Loader2, Save } from 'lucide-react';
import { useEffect } from 'react';
import { useForm, useWatch, Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import { useRecheckErrors } from './useRecheckErrors';

const MEAL_LEAD_TIME_OPTIONS = [5, 10, 15, 30, 60] as const;
const MEAL_GRACE_OPTIONS = [10, 15, 30, 45, 60, 90] as const;
const WATER_INTERVAL_OPTIONS = [15, 30, 60, 90, 120] as const;
const DAY_OF_WEEK_OPTIONS = [0, 1, 2, 3, 4, 5, 6] as const;

type MealLeadTime = (typeof MEAL_LEAD_TIME_OPTIONS)[number];
type MealGrace = (typeof MEAL_GRACE_OPTIONS)[number];
type WaterInterval = (typeof WATER_INTERVAL_OPTIONS)[number];
type DayOfWeek = (typeof DAY_OF_WEEK_OPTIONS)[number];

const TIME_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// Backend TimeOnly is "HH:mm:ss" local wall-clock time; the time inputs work in "HH:mm".
const toHHmm = (time: string): string => time.slice(0, 5);
const toTimeOnly = (hhmm: string): string => `${hhmm}:00`;

const isTime = (value: string): boolean => TIME_HHMM.test(value);
// An end earlier than the start is on the next day.
const endsNextDay = (start: string, end: string): boolean =>
  isTime(start) && isTime(end) && end < start;
const isWaterWindow = (start: string, end: string): boolean =>
  isTime(start) && isTime(end) && end !== start;

// Zod skips an object's own checks once a field has failed; these must report together with it.
const always = { when: () => true };

const dietReminderSettingsSchema = z
  .object({
    mealRemindersEnabled: z.boolean(),
    mealReminderLeadTimeMinutes: z.coerce
      .number()
      .int()
      .refine((v): v is MealLeadTime => (MEAL_LEAD_TIME_OPTIONS as readonly number[]).includes(v)),
    mealMissedGraceMinutes: z.coerce
      .number()
      .int()
      .refine((v): v is MealGrace => (MEAL_GRACE_OPTIONS as readonly number[]).includes(v)),
    waterRemindersEnabled: z.boolean(),
    waterReminderIntervalMinutes: z.coerce
      .number()
      .int()
      .refine((v): v is WaterInterval => (WATER_INTERVAL_OPTIONS as readonly number[]).includes(v)),
    waterWindowStartLocal: z.string(),
    waterWindowEndLocal: z.string(),
    weeklySummaryEnabled: z.boolean(),
    weeklySummaryDayOfWeekLocal: z.coerce
      .number()
      .int()
      .refine((v): v is DayOfWeek => (DAY_OF_WEEK_OPTIONS as readonly number[]).includes(v)),
    weeklySummaryTimeOfDayLocal: z.string(),
    goalAlertsEnabled: z.boolean(),
  })
  // A time counts only while its reminder is on: its field is disabled otherwise.
  .refine((d) => !d.weeklySummaryEnabled || isTime(d.weeklySummaryTimeOfDayLocal), {
    ...always,
    path: ['weeklySummaryTimeOfDayLocal'],
    error: 'form_errors.required',
  })
  .refine((d) => !d.waterRemindersEnabled || isTime(d.waterWindowStartLocal), {
    ...always,
    path: ['waterWindowStartLocal'],
    error: 'form_errors.required',
  })
  .refine((d) => !d.waterRemindersEnabled || isTime(d.waterWindowEndLocal), {
    ...always,
    path: ['waterWindowEndLocal'],
    error: 'form_errors.required',
  })
  .refine(
    (d) =>
      !d.waterRemindersEnabled ||
      !isTime(d.waterWindowStartLocal) ||
      !isTime(d.waterWindowEndLocal) ||
      isWaterWindow(d.waterWindowStartLocal, d.waterWindowEndLocal),
    {
      ...always,
      path: ['waterWindowEndLocal'],
      error: 'dietReminderSettings.water_window_empty',
    },
  );

type FormInput = z.input<typeof dietReminderSettingsSchema>;
type FormData = z.output<typeof dietReminderSettingsSchema>;

const DEFAULT_VALUES: FormInput = {
  mealRemindersEnabled: true,
  mealReminderLeadTimeMinutes: 15,
  mealMissedGraceMinutes: 30,
  waterRemindersEnabled: true,
  waterReminderIntervalMinutes: 60,
  waterWindowStartLocal: '06:00',
  waterWindowEndLocal: '22:00',
  weeklySummaryEnabled: true,
  weeklySummaryDayOfWeekLocal: 0,
  weeklySummaryTimeOfDayLocal: '08:00',
  goalAlertsEnabled: true,
};

export interface DietReminderSettingsFormProps {
  onSuccess?: () => void;
}

export function DietReminderSettingsForm({ onSuccess }: DietReminderSettingsFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();
  const settingsQuery = useDietReminderSettings();
  const settings = settingsQuery.data;
  const updateMutation = useUpdateDietReminderSettings();
  // `null` = never saved (`undefined` = not known). After a save the reload may still be on its way.
  const isSuggestion = settings === null && !updateMutation.isSuccess;

  const {
    register,
    handleSubmit,
    reset,
    control,
    getValues,
    getFieldState,
    trigger,
    formState: { defaultValues, errors, isDirty },
  } = useForm<FormInput, unknown, FormData>({
    resolver: zodResolver(dietReminderSettingsSchema),
    defaultValues: DEFAULT_VALUES,
  });

  const mealRemindersEnabled = useWatch({ control, name: 'mealRemindersEnabled' });
  const waterRemindersEnabled = useWatch({ control, name: 'waterRemindersEnabled' });
  const [waterWindowStart, waterWindowEnd] = useWatch({
    control,
    name: ['waterWindowStartLocal', 'waterWindowEndLocal'],
  });
  const weeklySummaryEnabled = useWatch({ control, name: 'weeklySummaryEnabled' });

  useEffect(() => {
    if (settings) {
      const inOptions = <T extends number>(opts: readonly T[], v: number, fallback: T): T =>
        (opts as readonly number[]).includes(v) ? (v as T) : fallback;

      // A background refetch must not wipe an edit in progress.
      // The error of such an edit stays too; isSubmitted makes it go away once the value is corrected.
      const next: FormInput = {
        mealRemindersEnabled: settings.mealRemindersEnabled,
        mealReminderLeadTimeMinutes: inOptions<MealLeadTime>(
          MEAL_LEAD_TIME_OPTIONS,
          Number(settings.mealReminderLeadTimeMinutes),
          15,
        ),
        mealMissedGraceMinutes: inOptions<MealGrace>(
          MEAL_GRACE_OPTIONS,
          Number(settings.mealMissedGraceMinutes),
          30,
        ),
        waterRemindersEnabled: settings.waterRemindersEnabled,
        waterReminderIntervalMinutes: inOptions<WaterInterval>(
          WATER_INTERVAL_OPTIONS,
          Number(settings.waterReminderIntervalMinutes),
          60,
        ),
        waterWindowStartLocal: toHHmm(settings.waterWindowStart),
        waterWindowEndLocal: toHHmm(settings.waterWindowEnd),
        weeklySummaryEnabled: settings.weeklySummaryEnabled,
        weeklySummaryDayOfWeekLocal: settings.weeklySummaryDayOfWeek,
        weeklySummaryTimeOfDayLocal: toHHmm(settings.weeklySummaryTimeOfDay),
        goalAlertsEnabled: settings.goalAlertsEnabled,
      };
      reset(next, { keepDirtyValues: true, keepErrors: true, keepIsSubmitted: true });
    }
  }, [settings, reset]);
  useRecheckErrors(settings, { getValues, getFieldState, trigger });

  useUnsavedInput(isDirty && !updateMutation.isPending);
  const onSubmit = async (values: FormData) => {
    // An invalid time only gets here while its reminder is off: the last saved one stays.
    const saved = { ...DEFAULT_VALUES, ...defaultValues };
    const data: FormData = {
      ...values,
      ...(!isWaterWindow(values.waterWindowStartLocal, values.waterWindowEndLocal) && {
        waterWindowStartLocal: saved.waterWindowStartLocal,
        waterWindowEndLocal: saved.waterWindowEndLocal,
      }),
      ...(!isTime(values.weeklySummaryTimeOfDayLocal) && {
        weeklySummaryTimeOfDayLocal: saved.weeklySummaryTimeOfDayLocal,
      }),
    };
    try {
      await updateMutation.mutateAsync({
        mealRemindersEnabled: data.mealRemindersEnabled,
        mealReminderLeadTimeMinutes: data.mealReminderLeadTimeMinutes,
        mealMissedGraceMinutes: data.mealMissedGraceMinutes,
        waterRemindersEnabled: data.waterRemindersEnabled,
        waterReminderIntervalMinutes: data.waterReminderIntervalMinutes,
        waterWindowStart: toTimeOnly(data.waterWindowStartLocal),
        waterWindowEnd: toTimeOnly(data.waterWindowEndLocal),
        weeklySummaryEnabled: data.weeklySummaryEnabled,
        weeklySummaryDayOfWeek: data.weeklySummaryDayOfWeekLocal,
        weeklySummaryTimeOfDay: toTimeOnly(data.weeklySummaryTimeOfDayLocal),
        goalAlertsEnabled: data.goalAlertsEnabled,
      });
    } catch {
      toast.error(t('dietReminderSettings.save_error'));
      return;
    }
    // What was saved is the new clean state.
    reset(data);
    toast.success(t('dietReminderSettings.save_success'));
    onSuccess?.();
  };

  // The default values over settings that were not read would replace them.
  if (loadFailed(settingsQuery) && !settingsQuery.data)
    return <LoadError queries={[settingsQuery]} />;

  if (settingsQuery.isPending) {
    return (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
    );
  }

  const showsNextDayHint =
    waterRemindersEnabled &&
    !errors.waterWindowEndLocal &&
    endsNextDay(waterWindowStart, waterWindowEnd);

  const dayLabel = (d: DayOfWeek): string =>
    t(`dietReminderSettings.day_of_week.${String(d)}`, {
      defaultValue: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d] ?? '',
    });

  return (
    <form
      onSubmit={(e) => {
        void handleSubmit(onSubmit)(e);
      }}
      noValidate
      className="gap-18px flex flex-col"
    >
      {isSuggestion && <Banner variant="info">{t('dietReminderSettings.suggested')}</Banner>}
      <Card>
        <CardContent className="space-y-1 pt-6">
          {/* Meal reminder row */}
          <div className="flex flex-col gap-2 rounded-lg px-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="flex items-center gap-3">
              <Checkbox id="mealRemindersEnabled" {...register('mealRemindersEnabled')} />
              <Label htmlFor="mealRemindersEnabled" className="cursor-pointer">
                {t('dietReminderSettings.meal_reminders_enabled_label')}
              </Label>
            </div>
            <div className="w-full sm:w-48 sm:shrink-0">
              <Controller
                control={control}
                name="mealReminderLeadTimeMinutes"
                render={({ field }) => (
                  <Select
                    id="mealReminderLeadTimeMinutes"
                    disabled={!mealRemindersEnabled}
                    aria-label={t('dietReminderSettings.meal_lead_time_label')}
                    value={String(field.value)}
                    onChange={(e) => {
                      field.onChange(Number(e.target.value));
                    }}
                  >
                    {MEAL_LEAD_TIME_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {t('dietReminderSettings.minutes_before', {
                          count: minutes,
                          defaultValue: '{{count}} min before',
                        })}
                      </option>
                    ))}
                  </Select>
                )}
              />
            </div>
          </div>

          {/* Meal-missed grace row */}
          <div className="flex flex-col gap-2 rounded-lg px-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <Label htmlFor="mealMissedGraceMinutes" className="cursor-pointer">
              {t('dietReminderSettings.meal_missed_grace_label')}
            </Label>
            <div className="w-full sm:w-48 sm:shrink-0">
              <Controller
                control={control}
                name="mealMissedGraceMinutes"
                render={({ field }) => (
                  <Select
                    id="mealMissedGraceMinutes"
                    disabled={!mealRemindersEnabled}
                    aria-label={t('dietReminderSettings.meal_missed_grace_label')}
                    value={String(field.value)}
                    onChange={(e) => {
                      field.onChange(Number(e.target.value));
                    }}
                  >
                    {MEAL_GRACE_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {t('dietReminderSettings.minutes_after', {
                          count: minutes,
                          defaultValue: '{{count}} min after',
                        })}
                      </option>
                    ))}
                  </Select>
                )}
              />
            </div>
          </div>

          <div className="border-border border-t" />

          {/* Water reminder row */}
          <div className="flex flex-col gap-2 rounded-lg px-1 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="flex items-center gap-3">
              <Checkbox
                id="waterRemindersEnabled"
                {...register('waterRemindersEnabled', {
                  deps: ['waterWindowStartLocal', 'waterWindowEndLocal'],
                })}
              />
              <Label htmlFor="waterRemindersEnabled" className="cursor-pointer">
                {t('dietReminderSettings.water_reminders_enabled_label')}
              </Label>
            </div>
            <div className="w-full sm:w-48 sm:shrink-0">
              <Controller
                control={control}
                name="waterReminderIntervalMinutes"
                render={({ field }) => (
                  <Select
                    id="waterReminderIntervalMinutes"
                    disabled={!waterRemindersEnabled}
                    aria-label={t('dietReminderSettings.water_interval_label')}
                    value={String(field.value)}
                    onChange={(e) => {
                      field.onChange(Number(e.target.value));
                    }}
                  >
                    {WATER_INTERVAL_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {t('dietReminderSettings.every_minutes', {
                          count: minutes,
                          defaultValue: 'every {{count}} min',
                        })}
                      </option>
                    ))}
                  </Select>
                )}
              />
            </div>
          </div>

          {/* Water window row */}
          <div className="grid grid-cols-1 gap-3 px-1 py-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="waterWindowStartLocal">
                {t('dietReminderSettings.water_window_start_label')}
              </Label>
              <Input
                id="waterWindowStartLocal"
                type="time"
                disabled={!waterRemindersEnabled}
                {...register('waterWindowStartLocal', { deps: ['waterWindowEndLocal'] })}
                {...errorProps('waterWindowStartLocal', errors.waterWindowStartLocal)}
              />
              {errors.waterWindowStartLocal && (
                <p
                  id="waterWindowStartLocal-error"
                  role="alert"
                  className="text-destructive text-xs"
                >
                  {translateError(t, errors.waterWindowStartLocal)}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="waterWindowEndLocal">
                {t('dietReminderSettings.water_window_end_label')}
              </Label>
              <Input
                id="waterWindowEndLocal"
                type="time"
                disabled={!waterRemindersEnabled}
                {...register('waterWindowEndLocal')}
                {...(showsNextDayHint && { 'aria-describedby': 'waterWindowEndLocal-hint' })}
                {...errorProps('waterWindowEndLocal', errors.waterWindowEndLocal)}
              />
              {errors.waterWindowEndLocal && (
                <p id="waterWindowEndLocal-error" role="alert" className="text-destructive text-xs">
                  {translateError(t, errors.waterWindowEndLocal)}
                </p>
              )}
              {showsNextDayHint && (
                <p id="waterWindowEndLocal-hint" className="text-muted-foreground text-xs">
                  {t('dietReminderSettings.water_window_next_day')}
                </p>
              )}
            </div>
          </div>

          <div className="border-border border-t" />

          {/* Weekly summary row */}
          <div className="flex items-center gap-3 rounded-lg px-1 py-3">
            <Checkbox
              id="weeklySummaryEnabled"
              {...register('weeklySummaryEnabled', { deps: ['weeklySummaryTimeOfDayLocal'] })}
            />
            <Label htmlFor="weeklySummaryEnabled" className="cursor-pointer">
              {t('dietReminderSettings.weekly_summary_label')}
            </Label>
          </div>

          <div className="grid grid-cols-1 gap-3 px-1 py-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="weeklySummaryDayOfWeekLocal">
                {t('dietReminderSettings.weekly_summary_day_label')}
              </Label>
              <Controller
                control={control}
                name="weeklySummaryDayOfWeekLocal"
                render={({ field }) => (
                  <Select
                    id="weeklySummaryDayOfWeekLocal"
                    disabled={!weeklySummaryEnabled}
                    value={String(field.value)}
                    onChange={(e) => {
                      field.onChange(Number(e.target.value));
                    }}
                  >
                    {DAY_OF_WEEK_OPTIONS.map((d) => (
                      <option key={d} value={d}>
                        {dayLabel(d)}
                      </option>
                    ))}
                  </Select>
                )}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="weeklySummaryTimeOfDayLocal">
                {t('dietReminderSettings.weekly_summary_time_label')}
              </Label>
              <Input
                id="weeklySummaryTimeOfDayLocal"
                type="time"
                disabled={!weeklySummaryEnabled}
                {...register('weeklySummaryTimeOfDayLocal')}
                {...errorProps('weeklySummaryTimeOfDayLocal', errors.weeklySummaryTimeOfDayLocal)}
              />
              {errors.weeklySummaryTimeOfDayLocal && (
                <p
                  id="weeklySummaryTimeOfDayLocal-error"
                  role="alert"
                  className="text-destructive text-xs"
                >
                  {translateError(t, errors.weeklySummaryTimeOfDayLocal)}
                </p>
              )}
            </div>
          </div>

          <div className="border-border border-t" />

          {/* Goal alerts row */}
          <div className="flex items-center gap-3 rounded-lg px-1 py-3">
            <Checkbox id="goalAlertsEnabled" {...register('goalAlertsEnabled')} />
            <Label htmlFor="goalAlertsEnabled" className="cursor-pointer">
              {t('dietReminderSettings.goal_alerts_label')}
            </Label>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button
          type="submit"
          size="xl"
          disabled={updateMutation.isPending || !(isDirty || isSuggestion)}
        >
          {updateMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('common.saving')}
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              {t('dietReminderSettings.save_btn')}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
