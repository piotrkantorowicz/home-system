import { zodResolver } from '@hookform/resolvers/zod';
import {
  useHydrationConfig,
  useUpdateHydrationConfig,
} from '@modules/diet-planner/api/hooks/useHydration';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Banner,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Label,
  Checkbox,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { Loader2, Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import { requiredNumber } from './optionalNumber';

const DEFAULT_DAILY_TARGET_ML = 2500;
const DEFAULT_GLASS_SIZE_ML = 250;

const RANGES = {
  dailyWaterTargetMl: { min: 100, max: 10000 },
  glassSizeMl: { min: 50, max: 2000 },
};

const hydrationConfigSchema = z.object({
  dailyWaterTargetMl: requiredNumber(RANGES.dailyWaterTargetMl),
  glassSizeMl: requiredNumber(RANGES.glassSizeMl),
  trackWaterIntake: z.boolean(),
});

type HydrationConfigFormInput = z.input<typeof hydrationConfigSchema>;
type HydrationConfigFormData = z.output<typeof hydrationConfigSchema>;

export interface HydrationConfigFormProps {
  onSuccess?: () => void;
}

export function HydrationConfigForm({ onSuccess }: HydrationConfigFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const toast = useToast();

  const configQuery = useHydrationConfig();
  const config = configQuery.data;
  const updateConfigMutation = useUpdateHydrationConfig();

  // `null` = never saved (`undefined` = not known). After a save the reload may still be on its way.
  const isSuggestion = config === null && !updateConfigMutation.isSuccess;

  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
    reset,
  } = useForm<HydrationConfigFormInput, unknown, HydrationConfigFormData>({
    resolver: zodResolver(hydrationConfigSchema),
    defaultValues: {
      dailyWaterTargetMl: DEFAULT_DAILY_TARGET_ML,
      glassSizeMl: DEFAULT_GLASS_SIZE_ML,
      trackWaterIntake: true,
    },
    // A background refetch must not wipe what the user is typing.
    // The error of such an edit stays too; isSubmitted makes it go away once the value is corrected.
    resetOptions: { keepDirtyValues: true, keepErrors: true, keepIsSubmitted: true },
    ...(config && {
      values: {
        dailyWaterTargetMl: config.dailyWaterTargetMl,
        glassSizeMl: config.glassSizeMl,
        trackWaterIntake: config.trackWaterIntake,
      },
    }),
  });

  useUnsavedInput(isDirty && !updateConfigMutation.isPending);
  const onSubmit = async (data: HydrationConfigFormData) => {
    try {
      await updateConfigMutation.mutateAsync(data);
    } catch {
      toast.error(t('hydration.settings_save_error'));
      return;
    }
    reset(data, { keepDirtyValues: false, keepErrors: false, keepIsSubmitted: false });
    toast.success(t('hydration.settings_saved'));
    onSuccess?.();
  };

  // Default values over a configuration that was not read would replace it.
  if (loadFailed(configQuery) && !configQuery.data) return <LoadError queries={[configQuery]} />;

  if (configQuery.isPending) {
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
      className="space-y-4"
    >
      {isSuggestion && <Banner variant="info">{t('hydration.suggested')}</Banner>}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('hydration.settings_header')}</CardTitle>
          <CardDescription>{t('hydration.settings_desc')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="dailyWaterTargetMl">{t('hydration.daily_target_label')}</Label>
              <Input
                id="dailyWaterTargetMl"
                type="number"
                step="50"
                {...errorProps('dailyWaterTargetMl', errors.dailyWaterTargetMl)}
                placeholder="2500"
                {...register('dailyWaterTargetMl')}
              />
              {errors.dailyWaterTargetMl && (
                <p
                  id="dailyWaterTargetMl-error"
                  role="alert"
                  className="text-destructive text-11-5px mt-1"
                >
                  {translateError(t, errors.dailyWaterTargetMl, RANGES.dailyWaterTargetMl)}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="glassSizeMl">{t('hydration.glass_size_label')}</Label>
              <Input
                id="glassSizeMl"
                type="number"
                step="10"
                {...errorProps('glassSizeMl', errors.glassSizeMl)}
                placeholder="250"
                {...register('glassSizeMl')}
              />
              {errors.glassSizeMl && (
                <p
                  id="glassSizeMl-error"
                  role="alert"
                  className="text-destructive text-11-5px mt-1"
                >
                  {translateError(t, errors.glassSizeMl, RANGES.glassSizeMl)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Checkbox id="trackWaterIntake" {...register('trackWaterIntake')} />
              <Label htmlFor="trackWaterIntake">{t('hydration.track_toggle_label')}</Label>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button
          type="submit"
          size="xl"
          disabled={updateConfigMutation.isPending || !(isDirty || isSuggestion)}
        >
          {updateConfigMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('common.saving')}
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              {t('hydration.save_settings_btn')}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
