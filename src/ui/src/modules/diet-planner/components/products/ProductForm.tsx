import { zodResolver } from '@hookform/resolvers/zod';
import { UnitOptions } from '@modules/diet-planner/components/UnitOptions';
import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { Banner, Button, Card } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { hasDirtyField } from '@shared/lib/hasDirtyField';
import { cn } from '@shared/lib/utils';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { macroEnergyShares } from '../../utils/macroEnergyShares';
import { DEFAULT_VISIBILITY, VISIBILITIES } from '../../utils/visibility';
import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

import type { ReactNode } from 'react';

const REQUIRED = 'form_errors.required';
const NON_NEGATIVE = 'form_errors.non_negative';
const POSITIVE = 'form_errors.positive';
const MAX_VALUE = 'form_errors.max_value';

const macro = z
  .number({ error: REQUIRED })
  .min(0, NON_NEGATIVE)
  .max(INPUT_LIMITS.maxMacroGramsPer100g, MAX_VALUE);

const productSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'form_errors.required')
    .max(INPUT_LIMITS.nameLength, 'form_errors.too_long'),
  caloriesPer100g: z.number({ error: REQUIRED }).min(0, NON_NEGATIVE),
  proteinPer100g: macro,
  carbsPer100g: macro,
  fatPer100g: macro,
  fiberPer100g: macro.optional(),
  defaultUnit: z.string(),
  densityGramsPerMl: z
    .number({ error: POSITIVE })
    .positive(POSITIVE)
    .max(INPUT_LIMITS.maxDensityGramsPerMl, MAX_VALUE)
    .optional(),
  gramPerPiece: z
    .number({ error: POSITIVE })
    .positive(POSITIVE)
    .max(INPUT_LIMITS.maxGramPerPiece, MAX_VALUE)
    .optional(),
  visibility: z.enum(VISIBILITIES),
});

export type ProductFormData = z.infer<typeof productSchema>;

interface ProductFormProps {
  /** Server's answer about the name, shown under it. */
  nameError?: string | undefined;
  defaultValues?: Partial<ProductFormData>;
  onSubmit: (data: ProductFormData) => void | Promise<void>;
  isSubmitting?: boolean;
  submitLabel?: string;
  /** Only the creator may change who sees the product; others keep it as is. */
  canChangeVisibility?: boolean;
}

// Macro colour sits on a dot, not the label text: the light macro tokens are under 4.5:1 as text.
const MACRO_DOT_CLASS: Record<string, string> = {
  proteinPer100g: 'bg-protein',
  carbsPer100g: 'bg-carbs',
  fatPer100g: 'bg-fat',
  fiberPer100g: 'bg-fiber',
};

export function ProductForm({
  defaultValues,
  onSubmit,
  isSubmitting,
  submitLabel,
  canChangeVisibility = true,
  nameError,
}: ProductFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const fmt = useFormat();
  const singleFlight = useSingleFlight();
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, dirtyFields },
  } = useForm<ProductFormData>({
    resolver: zodResolver(
      productSchema
        .extend({
          caloriesPer100g: productSchema.shape.caloriesPer100g.max(
            INPUT_LIMITS.maxCaloriesPer100g,
            'product_form.calories_max',
          ),
        })
        .refine((p) => p.defaultUnit !== 'piece' || p.gramPerPiece !== undefined, {
          error: 'product_form.piece_required',
          path: ['gramPerPiece'],
        }),
    ),
    defaultValues: { defaultUnit: 'g', visibility: DEFAULT_VISIBILITY, ...defaultValues },
  });

  useUnsavedInput(hasDirtyField(dirtyFields) && isSubmitting !== true);
  const calories = useWatch({ control, name: 'caloriesPer100g' }) || 0;
  const protein = useWatch({ control, name: 'proteinPer100g' }) || 0;
  const carbs = useWatch({ control, name: 'carbsPer100g' }) || 0;
  const fat = useWatch({ control, name: 'fatPer100g' }) || 0;

  const shares = macroEnergyShares({ protein, carbs, fat });
  const pct = (k: 'protein' | 'carbs' | 'fat'): number => Math.round(shares?.[k] ?? 0);
  const macroCal = protein * 4 + carbs * 4 + fat * 9;

  const overWeight = protein + carbs + fat > 100;
  // Nothing to compare until both the calories and at least one macro are there.
  const comparable = calories > 0 && macroCal > 0;
  const reconciles = comparable && Math.abs(macroCal - calories) / calories <= 0.15;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // Covers the validation too, which runs before the save.
        void singleFlight(() => handleSubmit(onSubmit)(e));
      }}
      className="gap-18px grid lg:grid-cols-3"
    >
      <Card className="flex flex-col gap-5 p-6 lg:col-span-2">
        <div>
          <div className="text-15px mb-3 font-bold">{t('product_form.basic_info')}</div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="name"
              label={t('product_form.name_label')}
              error={translateError(t, errors.name, { max: INPUT_LIMITS.nameLength }) ?? nameError}
              announce={!errors.name}
            >
              <input
                id="name"
                {...register('name')}
                maxLength={INPUT_LIMITS.nameLength}
                placeholder={t('product_form.name_placeholder')}
                className={inputClass(!!errors.name || !!nameError)}
                {...errorProps('name', errors.name ?? nameError)}
              />
            </Field>
            <Field
              id="defaultUnit"
              label={t('product_form.unit_label')}
              error={translateError(t, errors.defaultUnit)}
            >
              <select
                id="defaultUnit"
                {...register('defaultUnit')}
                className={inputClass(!!errors.defaultUnit)}
                {...errorProps('defaultUnit', errors.defaultUnit)}
              >
                <UnitOptions current={defaultValues?.defaultUnit} />
              </select>
            </Field>
            {canChangeVisibility ? (
              <Field
                id="visibility"
                label={t('visibility.label')}
                error={translateError(t, errors.visibility)}
                hint={t('visibility.hint')}
              >
                <select
                  id="visibility"
                  {...register('visibility')}
                  className={inputClass(!!errors.visibility)}
                  {...errorProps('visibility', errors.visibility)}
                >
                  {VISIBILITIES.map((v) => (
                    <option key={v} value={v}>
                      {t(`visibility.${v}`)}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>
        </div>

        <div className="border-border border-t pt-5">
          <div className="text-15px mb-3 font-bold">{t('product_form.nutrition_header')}</div>
          <div className="grid gap-4 sm:grid-cols-3">
            <NumField
              id="caloriesPer100g"
              label={t('product_form.calories_label')}
              register={register}
              error={translateError(t, errors.caloriesPer100g, {
                max: INPUT_LIMITS.maxCaloriesPer100g,
              })}
            />
            <NumField
              id="proteinPer100g"
              label={t('product_form.protein_label')}
              register={register}
              error={translateError(t, errors.proteinPer100g, {
                max: INPUT_LIMITS.maxMacroGramsPer100g,
              })}
            />
            <NumField
              id="carbsPer100g"
              label={t('product_form.carbs_label')}
              register={register}
              error={translateError(t, errors.carbsPer100g, {
                max: INPUT_LIMITS.maxMacroGramsPer100g,
              })}
            />
            <NumField
              id="fatPer100g"
              label={t('product_form.fat_label')}
              register={register}
              error={translateError(t, errors.fatPer100g, {
                max: INPUT_LIMITS.maxMacroGramsPer100g,
              })}
            />
            <NumField
              id="fiberPer100g"
              label={t('product_form.fiber_label')}
              register={register}
              error={translateError(t, errors.fiberPer100g, {
                max: INPUT_LIMITS.maxMacroGramsPer100g,
              })}
              optional
            />
          </div>
        </div>

        <div className="border-border border-t pt-5">
          <div className="text-15px mb-3 font-bold">{t('product_form.conversions_header')}</div>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumField
              id="densityGramsPerMl"
              label={t('product_form.density_label')}
              register={register}
              error={translateError(t, errors.densityGramsPerMl, {
                max: INPUT_LIMITS.maxDensityGramsPerMl,
              })}
              optional
              hint={t('product_form.density_help')}
              step="0.01"
            />
            <NumField
              id="gramPerPiece"
              label={t('product_form.piece_label')}
              register={register}
              error={translateError(t, errors.gramPerPiece, { max: INPUT_LIMITS.maxGramPerPiece })}
              optional
              hint={t('product_form.piece_help')}
            />
          </div>
        </div>

        <div className="border-border flex justify-end gap-3 border-t pt-5">
          <Button
            type="button"
            variant="outline"
            size="xl"
            onClick={() => {
              window.history.back();
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" size="xl" disabled={isSubmitting}>
            {isSubmitting ? t('product_form.saving') : (submitLabel ?? t('common.save'))}
          </Button>
        </div>
      </Card>

      <div className="gap-18px flex flex-col">
        <Card className="p-22px flex flex-col gap-3">
          <div className="text-15px font-bold">{t('product_form.macro_summary')}</div>
          <div className="flex h-3 overflow-hidden rounded-full">
            {(['protein', 'carbs', 'fat'] as const).map((k) => (
              <div
                key={k}
                style={{
                  width: `${String(shares?.[k] ?? 0)}%`,
                  background: `var(--color-${k})`,
                }}
              />
            ))}
          </div>
          <div className="flex flex-col">
            {(
              [
                ['protein', t('products.table.protein'), protein],
                ['carbs', t('products.table.carbs'), carbs],
                ['fat', t('products.table.fat'), fat],
              ] as const
            ).map(([k, label, grams]) => (
              <div key={k} className="text-12-5px flex items-center justify-between py-1.5">
                <span className="inline-flex items-center gap-2 font-semibold">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: `var(--color-${k})` }}
                  />
                  {label}
                </span>
                <span className="text-text-2 tnum">
                  {fmt.exactQuantity(grams, 'Gram')} · {pct(k)}%
                </span>
              </div>
            ))}
          </div>

          {overWeight ? (
            <Banner variant="warning">
              {t('product_form.macro_warning', {
                total: fmt.exactQuantity(protein + carbs + fat, 'Gram'),
              })}
            </Banner>
          ) : !comparable ? null : reconciles ? (
            <Banner variant="success">{t('product_form.macros_reconcile')}</Banner>
          ) : (
            <Banner variant="warning" title={t('product_form.macros_mismatch_title')}>
              {t('product_form.macros_mismatch', {
                macroCal: fmt.number(macroCal),
                calories: fmt.number(calories),
              })}
            </Banner>
          )}
        </Card>
      </div>
    </form>
  );
}

function inputClass(invalid: boolean): string {
  return cn(
    'h-42px max-md:min-h-11 w-full rounded-13px border px-3 text-13px outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
    invalid ? 'border-destructive' : 'border-input bg-secondary',
  );
}

function Field({
  id,
  label,
  dotClassName,
  error,
  announce,
  hint,
  children,
}: {
  id: string;
  label: string;
  dotClassName?: string;
  error?: string | undefined;
  /** For an error that comes from the server: no field gets the focus then. */
  announce?: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className={cn(
          'text-12px mb-1 block font-semibold',
          error ? 'text-destructive' : 'text-text-2',
        )}
      >
        {dotClassName ? (
          <span
            aria-hidden="true"
            className={cn('mr-1.5 inline-block size-2 rounded-full', dotClassName)}
          />
        ) : null}
        {label}
      </label>
      <div className={cn(error && 'bg-destructive/7 rounded-13px')}>{children}</div>
      {error ? (
        <p
          id={`${id}-error`}
          role={announce ? 'alert' : undefined}
          className="text-destructive text-11-5px mt-1"
        >
          {error}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-11-5px mt-1">{hint}</p>
      ) : null}
    </div>
  );
}

function NumField({
  id,
  label,
  register,
  error,
  optional = false,
  hint,
  step = '0.1',
}: {
  id: keyof ProductFormData;
  label: string;
  register: ReturnType<typeof useForm<ProductFormData>>['register'];
  error?: string | undefined;
  optional?: boolean;
  hint?: string;
  step?: string;
}) {
  const opts = optional
    ? { setValueAs: (v: string) => (v === '' ? undefined : Number(v)) }
    : { valueAsNumber: true };
  return (
    <Field
      id={id}
      label={label}
      error={error}
      {...(hint ? { hint } : {})}
      {...(MACRO_DOT_CLASS[id] ? { dotClassName: MACRO_DOT_CLASS[id] } : {})}
    >
      <input
        id={id}
        type="number"
        step={step}
        placeholder="0"
        {...register(id, opts)}
        className={cn(inputClass(!!error), 'tnum')}
        {...errorProps(id, error)}
      />
    </Field>
  );
}
