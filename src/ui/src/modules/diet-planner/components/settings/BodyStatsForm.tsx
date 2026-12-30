import { zodResolver } from '@hookform/resolvers/zod';
import {
  useProfile,
  useCreateProfile,
  useUpdateProfile,
} from '@modules/diet-planner/api/hooks/useProfile';
import { normalizeWeight } from '@modules/diet-planner/utils/normalizeWeight';
import { weightField } from '@modules/diet-planner/utils/weightField';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Label,
  DatePicker,
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { usePreferences, type Preferences } from '@shared/hooks/usePreferences';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { Loader2, Save } from 'lucide-react';
import { useForm, Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import { optionalNumber } from './optionalNumber';
import { useRecheckErrors } from './useRecheckErrors';

const HEIGHT_RANGE = { min: 1, max: 300 };

/** A select whose "—" option, `''`, means not set. */
const optionalChoice = <const T extends readonly string[]>(options: T) =>
  z
    .preprocess(
      (value) => (value === '' ? null : value),
      z.enum(options, 'form_errors.invalid_option').nullable(),
    )
    .optional();

const bodyStatsSchema = (weightRange: { min: number; max: number }) =>
  z.object({
    dateOfBirth: z.string().nullable().optional(),
    gender: optionalChoice(['Male', 'Female', 'Other']),
    heightCm: optionalNumber(HEIGHT_RANGE),
    /** Both weights are in the chosen unit. */
    currentWeight: optionalNumber(weightRange),
    targetWeight: optionalNumber(weightRange),
    activityLevel: optionalChoice([
      'Sedentary',
      'LightlyActive',
      'ModeratelyActive',
      'VeryActive',
      'ExtraActive',
    ]),
  });

type BodyStatsFormInput = z.input<ReturnType<typeof bodyStatsSchema>>;
type BodyStatsFormData = z.output<ReturnType<typeof bodyStatsSchema>>;

export interface BodyStatsFormProps {
  onSuccess?: () => void;
}

export function BodyStatsForm(props: BodyStatsFormProps) {
  const { prefs } = usePreferences();
  // A new unit starts a new form: a number typed in the old one would change its meaning.
  return <BodyStatsFields key={prefs.weightUnit} unit={prefs.weightUnit} {...props} />;
}

function BodyStatsFields({
  unit,
  onSuccess,
}: BodyStatsFormProps & { unit: Preferences['weightUnit'] }) {
  // React Compiler's memoization mis-tracks react-hook-form's Proxy-based `formState`
  // (isDirty stops updating after a reset() call from elsewhere in the component, even
  // though the underlying value does change) — opt this component out. See #374.
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();
  const profileQuery = useProfile();
  const profile = profileQuery.data;
  const createMutation = useCreateProfile();
  const updateMutation = useUpdateProfile();
  const fmt = useFormat();
  const weight = weightField(unit);
  const oneDecimal = (value: number) => fmt.number(value, { max: 1 });
  const weightRange = {
    min: oneDecimal(weight.range.min),
    max: oneDecimal(weight.range.max),
  };
  const inField = (kg: number | string | null | undefined) =>
    kg === null || kg === undefined ? null : weight.toField(normalizeWeight(kg));
  const inKg = (value: number | null | undefined, saved: number | string | null | undefined) =>
    value === null || value === undefined
      ? null
      : weight.toKg(value, saved === null || saved === undefined ? null : normalizeWeight(saved));
  const saveMutation = profile ? updateMutation : createMutation;

  const {
    register,
    handleSubmit,
    reset,
    getValues,
    getFieldState,
    trigger,
    control,
    formState: { errors, isDirty },
  } = useForm<BodyStatsFormInput, unknown, BodyStatsFormData>({
    resolver: zodResolver(bodyStatsSchema(weight.range)),
    defaultValues: {
      dateOfBirth: null,
      gender: null,
      heightCm: null,
      currentWeight: null,
      targetWeight: null,
      activityLevel: null,
    },
    // Untouched fields follow the server (a logged weight changes the current one, #952), but a
    // background refetch must never wipe an in-progress edit (#374).
    // The error of such an edit stays too; isSubmitted makes it go away once the value is corrected.
    resetOptions: { keepDirtyValues: true, keepErrors: true, keepIsSubmitted: true },
    ...(profile && {
      values: {
        dateOfBirth: profile.dateOfBirth ?? null,
        gender: profile.gender ?? null,
        heightCm: profile.heightCm ?? null,
        currentWeight: inField(profile.currentWeightKg),
        targetWeight: inField(profile.targetWeightKg),
        activityLevel: profile.activityLevel ?? null,
      },
    }),
  });

  useRecheckErrors(profile, { getValues, getFieldState, trigger });
  useUnsavedInput(isDirty && !saveMutation.isPending);
  const onSubmit = async (data: BodyStatsFormData) => {
    const request = {
      dateOfBirth: data.dateOfBirth ?? null,
      gender: data.gender ?? null,
      heightCm: data.heightCm ?? null,
      currentWeightKg: inKg(data.currentWeight, profile?.currentWeightKg),
      targetWeightKg: inKg(data.targetWeight, profile?.targetWeightKg),
      activityLevel: data.activityLevel ?? null,
    };
    try {
      await saveMutation.mutateAsync(request);
    } catch {
      toast.error(t('profile.save_error'));
      return;
    }
    // Inputs hold strings, so keepDirtyValues would keep the saved field dirty
    // against the refetched number. RHF merges resetOptions into reset(); override.
    const { currentWeightKg, targetWeightKg, ...rest } = request;
    reset(
      {
        ...rest,
        currentWeight: inField(currentWeightKg),
        targetWeight: inField(targetWeightKg),
      },
      { keepDirtyValues: false, keepErrors: false, keepIsSubmitted: false },
    );
    toast.success(t('profile.save_success'));
    onSuccess?.();
  };

  // A blank form over a profile that was not read would replace it.
  if (loadFailed(profileQuery) && !profileQuery.data)
    return <LoadError queries={[profileQuery]} title={t('profile.tab_profile')} />;

  if (profileQuery.isPending) {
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
      {/* Personal Info — dateOfBirth, gender, activityLevel */}
      <Card>
        <CardHeader>
          <CardTitle className="text-15px">{t('profile.personal_header')}</CardTitle>
          <CardDescription>{t('profile.personal_desc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label id="date-of-birth-label">{t('profile.date_of_birth')}</Label>
              <Controller
                name="dateOfBirth"
                control={control}
                render={({ field }) => (
                  <DatePicker
                    testId="date-of-birth-picker"
                    labelledBy="date-of-birth-label"
                    describedBy={errors.dateOfBirth && 'dateOfBirth-error'}
                    value={field.value}
                    onChange={field.onChange}
                    placeholder={t('profile.date_of_birth_placeholder', 'Pick a date')}
                    className="mt-1"
                  />
                )}
              />
              {errors.dateOfBirth && (
                <p
                  id="dateOfBirth-error"
                  role="alert"
                  className="text-destructive text-11-5px mt-1"
                >
                  {translateError(t, errors.dateOfBirth)}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="gender">{t('profile.gender')}</Label>
              <Select
                id="gender"
                className="mt-1"
                {...errorProps('gender', errors.gender)}
                {...register('gender')}
              >
                <option value="">—</option>
                <option value="Male">{t('profile.gender_male')}</option>
                <option value="Female">{t('profile.gender_female')}</option>
                <option value="Other">{t('profile.gender_other')}</option>
              </Select>
              {errors.gender && (
                <p id="gender-error" role="alert" className="text-destructive text-11-5px mt-1">
                  {translateError(t, errors.gender)}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="activityLevel">{t('profile.activity_level')}</Label>
              <Select
                id="activityLevel"
                className="mt-1"
                {...errorProps('activityLevel', errors.activityLevel)}
                {...register('activityLevel')}
              >
                <option value="">—</option>
                <option value="Sedentary">{t('profile.activity_sedentary')}</option>
                <option value="LightlyActive">{t('profile.activity_lightly')}</option>
                <option value="ModeratelyActive">{t('profile.activity_moderately')}</option>
                <option value="VeryActive">{t('profile.activity_very')}</option>
                <option value="ExtraActive">{t('profile.activity_extra')}</option>
              </Select>
              {errors.activityLevel && (
                <p
                  id="activityLevel-error"
                  role="alert"
                  className="text-destructive text-11-5px mt-1"
                >
                  {translateError(t, errors.activityLevel)}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Body Measurements — height, current and target weight */}
      <Card>
        <CardHeader>
          <CardTitle className="text-15px">{t('profile.measurements_header')}</CardTitle>
          <CardDescription>{t('profile.measurements_desc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="heightCm">{t('profile.height')}</Label>
              <Input
                id="heightCm"
                type="number"
                step="0.1"
                placeholder="e.g., 175"
                className="tnum"
                {...errorProps('heightCm', errors.heightCm)}
                {...register('heightCm')}
              />
              {errors.heightCm && (
                <p id="heightCm-error" role="alert" className="text-destructive text-11-5px mt-1">
                  {translateError(t, errors.heightCm, HEIGHT_RANGE)}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="currentWeight">{t('profile.current_weight', { unit })}</Label>
              <Input
                id="currentWeight"
                type="number"
                step="0.1"
                placeholder={oneDecimal(weight.toField(75))}
                className="tnum"
                {...errorProps('currentWeight', errors.currentWeight)}
                {...register('currentWeight')}
              />
              {errors.currentWeight && (
                <p
                  id="currentWeight-error"
                  role="alert"
                  className="text-destructive text-11-5px mt-1"
                >
                  {translateError(t, errors.currentWeight, weightRange)}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="targetWeight">{t('profile.target_weight', { unit })}</Label>
              <Input
                id="targetWeight"
                type="number"
                step="0.1"
                placeholder={oneDecimal(weight.toField(70))}
                className="tnum"
                {...errorProps('targetWeight', errors.targetWeight)}
                {...register('targetWeight')}
              />
              {errors.targetWeight && (
                <p
                  id="targetWeight-error"
                  role="alert"
                  className="text-destructive text-11-5px mt-1"
                >
                  {translateError(t, errors.targetWeight, weightRange)}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Save */}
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
              {t('profile.save_btn')}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
