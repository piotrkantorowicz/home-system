import { zodResolver } from '@hookform/resolvers/zod';
import { useProducts } from '@modules/diet-planner/api/hooks/useProducts';
import { UnitOptions } from '@modules/diet-planner/components/UnitOptions';
import { INPUT_LIMITS } from '@modules/diet-planner/limits';
import { maxAmount } from '@modules/diet-planner/units';
import {
  Button,
  Input,
  Label,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Select,
  Textarea,
} from '@shared/components/ui';
import { useSingleFlight } from '@shared/hooks/useSingleFlight';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { hasDirtyField } from '@shared/lib/hasDirtyField';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { DEFAULT_VISIBILITY, VISIBILITIES } from '../../utils/visibility';
import { errorProps } from '../errorProps';
import { translateError } from '../translateError';

const REQUIRED = 'form_errors.required';
const SELECT_PRODUCT = 'form_errors.select_product';
const MAX_VALUE = 'form_errors.max_value';
const LISTED_TWICE = 'form_errors.product_listed_twice';

// Zod also reports a whole number that is too large to be exact here.
const wholeNumberError = ({ code }: { code?: string }) =>
  code === 'too_big' ? 'form_errors.too_large' : 'form_errors.whole_number';

const ingredientSchema = z
  .object({
    productId: z.string().min(1, SELECT_PRODUCT),
    productName: z.string().min(1, SELECT_PRODUCT),
    amount: z.number({ error: REQUIRED }).positive('form_errors.positive'),
    unit: z.string().min(1, REQUIRED),
  })
  .refine((i) => i.amount <= maxAmount(i.unit), { error: MAX_VALUE, path: ['amount'] });

const recipeSchema = z.object({
  name: z.string().trim().min(1, REQUIRED).max(INPUT_LIMITS.nameLength, 'form_errors.too_long'),
  description: z.string().optional(),
  instructions: z.string().optional(),
  servings: z
    .number({ error: REQUIRED })
    .min(1, 'form_errors.min_value')
    .int({ error: wholeNumberError })
    .max(INPUT_LIMITS.maxRecipeServings, MAX_VALUE),
  prepTimeMinutes: z
    .number({ error: REQUIRED })
    .min(0, 'form_errors.non_negative')
    .int({ error: wholeNumberError })
    .optional(),
  visibility: z.enum(VISIBILITIES),
  ingredients: z
    .array(ingredientSchema)
    .min(1, 'form_errors.ingredient_required')
    .superRefine(
      (rows, ctx) => {
        rows.forEach(({ productId }, index) => {
          if (rows.findIndex((row) => row.productId === productId) < index)
            ctx.addIssue({ code: 'custom', message: LISTED_TWICE, path: [index, 'productId'] });
        });
      },
      // Zod would skip this check while another field, such as an empty amount, is wrong.
      { when: () => true },
    ),
});

export type RecipeFormData = z.infer<typeof recipeSchema>;

interface RecipeFormProps {
  defaultValues?: Partial<RecipeFormData>;
  onSubmit: (data: RecipeFormData) => void | Promise<void>;
  isSubmitting?: boolean;
  submitLabel?: string;
  /** Only the creator may change who sees the recipe; others keep it as is. */
  canChangeVisibility?: boolean;
  /** Shown at the top of the basic information. */
  photoField?: React.ReactNode;
  /** A photo was chosen or removed and is not saved yet. */
  photoChanged?: boolean;
}

interface ProductPickerProps {
  value: { productId: string; productName: string };
  onChange: (next: { productId: string; productName: string; defaultUnit: string }) => void;
  placeholder?: string;
  invalid?: boolean;
  inputId?: string;
}

function ProductPicker({ value, onChange, placeholder, invalid, inputId }: ProductPickerProps) {
  // Local input state — the form's productId stays untouched until the user actually
  // picks an option, so typing without selecting and then blurring leaves the row alone.
  const [inputValue, setInputValue] = useState(value.productName);
  const [lastCommittedName, setLastCommittedName] = useState(value.productName);
  if (value.productName !== lastCommittedName) {
    setLastCommittedName(value.productName);
    setInputValue(value.productName);
  }
  const [isOpen, setIsOpen] = useState(false);
  const blurTimeoutRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [popoverRect, setPopoverRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  useEffect(
    () => () => {
      if (blurTimeoutRef.current !== null) window.clearTimeout(blurTimeoutRef.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!isOpen) return;
    const updateRect = () => {
      const input = inputRef.current;
      if (!input) return;
      const rect = input.getBoundingClientRect();
      setPopoverRect({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    };
    updateRect();
    window.addEventListener('scroll', updateRect, true);
    window.addEventListener('resize', updateRect);
    return () => {
      window.removeEventListener('scroll', updateRect, true);
      window.removeEventListener('resize', updateRect);
    };
  }, [isOpen]);

  const { data: results } = useProducts({
    search: inputValue,
    onlyMine: false,
    page: 1,
    pageSize: 10,
  });
  const products = results?.items ?? [];

  const commit = (product: { id: string; name: string; defaultUnit: string }) => {
    onChange({
      productId: product.id,
      productName: product.name,
      defaultUnit: product.defaultUnit,
    });
    setInputValue(product.name);
    setIsOpen(false);
  };

  const handleBlur = () => {
    blurTimeoutRef.current = window.setTimeout(() => {
      const exact = products.find((p) => p.name === inputValue);
      if (exact && exact.id !== value.productId) {
        commit(exact);
      } else {
        // No new selection: snap the input back to whatever was last committed.
        // Form state (productId/productName) is untouched, so a previously picked
        // product stays picked.
        setInputValue(value.productName);
      }
      setIsOpen(false);
    }, 150);
  };

  const handleFocus = () => {
    if (blurTimeoutRef.current !== null) {
      window.clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = null;
    }
    setIsOpen(true);
  };

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        id={inputId}
        value={inputValue}
        placeholder={placeholder}
        autoComplete="off"
        {...errorProps(inputId ?? '', invalid)}
        aria-autocomplete="list"
        aria-expanded={isOpen}
        role="combobox"
        onChange={(e) => {
          setInputValue(e.target.value);
          setIsOpen(true);
        }}
        onFocus={handleFocus}
        onBlur={handleBlur}
      />
      {isOpen &&
        products.length > 0 &&
        popoverRect &&
        createPortal(
          <ul
            role="listbox"
            className="bg-popover text-popover-foreground border-border fixed z-[60] max-h-60 overflow-auto rounded-lg border shadow-lg"
            style={{
              top: popoverRect.top,
              left: popoverRect.left,
              width: popoverRect.width,
            }}
          >
            {products.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={product.id === value.productId}
                  className="hover:bg-accent hover:text-accent-foreground w-full px-4 py-2 text-left text-sm"
                  onMouseDown={(e) => {
                    // Prevent the input's blur from firing before we commit.
                    e.preventDefault();
                    commit(product);
                  }}
                >
                  {product.name}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </div>
  );
}

export function RecipeForm({
  defaultValues,
  onSubmit,
  isSubmitting,
  submitLabel,
  canChangeVisibility = true,
  photoField,
  photoChanged = false,
}: RecipeFormProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation();
  const singleFlight = useSingleFlight();

  const {
    register,
    handleSubmit,
    control,
    setValue,
    trigger,
    formState: { errors, dirtyFields },
  } = useForm<RecipeFormData>({
    resolver: zodResolver(recipeSchema),
    defaultValues: {
      servings: 1,
      visibility: DEFAULT_VISIBILITY,
      ingredients: [{ productId: '', productName: '', amount: 0, unit: 'g' }],
      ...defaultValues,
    },
  });

  useUnsavedInput((photoChanged || hasDirtyField(dirtyFields)) && isSubmitting !== true);
  const submitButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isSubmitting) return;
    const button = submitButton.current;
    return () => {
      // The browser drops the focus of a disabled button: give it back when the save has failed.
      if (document.activeElement === document.body) button?.focus();
    };
  }, [isSubmitting]);

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'ingredients',
  });

  /**
   * Changing or removing one of two equal rows also settles the error on the other. Call it after `remove`, which has
   * then already moved the errors to the new row numbers.
   */
  const recheckListedTwice = () => {
    errors.ingredients?.forEach?.((row, index) => {
      if (row?.productId?.message === LISTED_TWICE)
        // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
        void trigger(`ingredients.${index}.productId`);
    });
  };

  const watchedServings = useWatch({ control, name: 'servings' }) || 1;
  const watchedPrepTime = useWatch({ control, name: 'prepTimeMinutes' });
  const watchedIngredients = useWatch({ control, name: 'ingredients' });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // Covers the validation too, which runs before the save.
        void singleFlight(() => handleSubmit(onSubmit)(e));
      }}
    >
      {/* Closed while saving: a change made now would be lost, and Cancel would not stop the save. */}
      <fieldset disabled={isSubmitting} className="gap-18px flex min-w-0 flex-col">
        <Card>
          <CardHeader>
            <CardTitle>{t('recipe_form.basic_info')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {photoField}
            <div>
              <Label htmlFor="name">{t('recipe_form.name_label')}</Label>
              <Input
                id="name"
                {...errorProps('name', errors.name)}
                {...register('name')}
                maxLength={INPUT_LIMITS.nameLength}
                placeholder={t('recipe_form.name_placeholder')}
              />
              {errors.name && (
                <p id="name-error" role="alert" className="text-destructive mt-1.5 text-sm">
                  {translateError(t, errors.name, { max: INPUT_LIMITS.nameLength })}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="description">{t('recipe_form.description_label')}</Label>
              <Textarea
                id="description"
                {...errorProps('description', errors.description)}
                {...register('description')}
                placeholder={t('recipe_form.description_placeholder')}
                rows={3}
              />
              {errors.description && (
                <p id="description-error" role="alert" className="text-destructive mt-1.5 text-sm">
                  {translateError(t, errors.description)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="servings">{t('recipe_form.servings_label')}</Label>
                <Input
                  id="servings"
                  {...errorProps('servings', errors.servings)}
                  type="number"
                  {...register('servings', { valueAsNumber: true })}
                  placeholder="1"
                />
                {errors.servings && (
                  <p id="servings-error" role="alert" className="text-destructive mt-1.5 text-sm">
                    {translateError(t, errors.servings, {
                      min: 1,
                      max: INPUT_LIMITS.maxRecipeServings,
                    })}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="prepTimeMinutes">{t('recipe_form.prep_time_label')}</Label>
                <Input
                  id="prepTimeMinutes"
                  {...errorProps('prepTimeMinutes', errors.prepTimeMinutes)}
                  type="number"
                  {...register('prepTimeMinutes', {
                    setValueAs: (v: string) => (v === '' ? undefined : Number(v)),
                  })}
                  placeholder="30"
                />
                {errors.prepTimeMinutes && (
                  <p
                    id="prepTimeMinutes-error"
                    role="alert"
                    className="text-destructive mt-1.5 text-sm"
                  >
                    {translateError(t, errors.prepTimeMinutes)}
                  </p>
                )}
              </div>
            </div>

            {canChangeVisibility ? (
              <div>
                <Label htmlFor="visibility">{t('visibility.label')}</Label>
                <Select id="visibility" {...register('visibility')}>
                  {VISIBILITIES.map((v) => (
                    <option key={v} value={v}>
                      {t(`visibility.${v}`)}
                    </option>
                  ))}
                </Select>
                <p className="text-muted-foreground mt-1.5 text-xs">{t('visibility.hint')}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{t('recipe_form.ingredients_header')}</CardTitle>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  append({ productId: '', productName: '', amount: 0, unit: 'g' });
                }}
              >
                <Plus className="mr-2 h-4 w-4" />
                {t('recipe_form.add_ingredient')}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {fields.map((field, index) => {
              const idx = index;
              const idxStr = String(index);
              const row = watchedIngredients[idx];
              return (
                <div key={field.id} className="flex items-start gap-3">
                  <div className="grid flex-1 gap-3 sm:grid-cols-[2fr_0.8fr_0.8fr]">
                    <div>
                      <Label htmlFor={`ingredients.${idxStr}.productName`}>
                        {t('recipe_form.product_label')}
                      </Label>
                      <ProductPicker
                        inputId={`ingredients.${idxStr}.productName`}
                        placeholder={t('recipe_form.product_placeholder')}
                        invalid={!!errors.ingredients?.[index]?.productId}
                        value={{
                          productId: row?.productId ?? '',
                          productName: row?.productName ?? '',
                        }}
                        onChange={(next) => {
                          // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                          setValue(`ingredients.${idx}.productName`, next.productName, {
                            shouldValidate: true,
                            shouldDirty: true,
                          });
                          // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                          setValue(`ingredients.${idx}.productId`, next.productId, {
                            shouldValidate: true,
                            shouldDirty: true,
                          });
                          // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                          setValue(`ingredients.${idx}.unit`, next.defaultUnit, {
                            shouldDirty: true,
                          });
                          if (errors.ingredients?.[index]?.amount)
                            // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                            void trigger(`ingredients.${idx}.amount`);
                          recheckListedTwice();
                        }}
                      />
                      {errors.ingredients?.[index]?.productId && (
                        <p
                          id={`ingredients.${idxStr}.productName-error`}
                          role="alert"
                          className="text-destructive mt-1.5 text-sm"
                        >
                          {translateError(t, errors.ingredients[index].productId)}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label htmlFor={`ingredients.${idxStr}.amount`}>
                        {t('recipe_form.amount_label')}
                      </Label>
                      <Input
                        id={`ingredients.${idxStr}.amount`}
                        {...errorProps(
                          `ingredients.${idxStr}.amount`,
                          errors.ingredients?.[index]?.amount,
                        )}
                        type="number"
                        step="0.1"
                        // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                        {...register(`ingredients.${idx}.amount`, { valueAsNumber: true })}
                        placeholder="100"
                      />
                      {errors.ingredients?.[index]?.amount && (
                        <p
                          id={`ingredients.${idxStr}.amount-error`}
                          role="alert"
                          className="text-destructive mt-1.5 text-sm"
                        >
                          {translateError(t, errors.ingredients[index].amount, {
                            max: maxAmount(row?.unit ?? 'g'),
                          })}
                        </p>
                      )}
                    </div>

                    <div>
                      <Label htmlFor={`ingredients.${idxStr}.unit`}>
                        {t('recipe_form.unit_label')}
                      </Label>
                      <Select
                        id={`ingredients.${idxStr}.unit`}
                        {...errorProps(
                          `ingredients.${idxStr}.unit`,
                          errors.ingredients?.[index]?.unit,
                        )}
                        // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                        {...register(`ingredients.${idx}.unit`, {
                          // The highest amount depends on the unit.
                          // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- RHF requires number index
                          deps: `ingredients.${idx}.amount`,
                        })}
                      >
                        <UnitOptions current={row?.unit} />
                      </Select>
                      {errors.ingredients?.[index]?.unit && (
                        <p
                          id={`ingredients.${idxStr}.unit-error`}
                          role="alert"
                          className="text-destructive mt-1.5 text-sm"
                        >
                          {translateError(t, errors.ingredients[index].unit)}
                        </p>
                      )}
                    </div>
                  </div>

                  {fields.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        remove(index);
                        recheckListedTwice();
                      }}
                      className="hover:text-destructive mt-8"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              );
            })}

            {errors.ingredients && typeof errors.ingredients.message === 'string' && (
              <p role="alert" className="text-destructive text-sm">
                {t(errors.ingredients.message)}
              </p>
            )}

            {fields.length === 0 && (
              <div className="text-muted-foreground py-10 text-center">
                <p className="mb-3">{t('recipe_form.no_ingredients')}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    append({ productId: '', productName: '', amount: 0, unit: 'g' });
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  {t('recipe_form.add_first_ingredient')}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('recipe_form.instructions_header')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Label htmlFor="instructions">{t('recipe_form.instructions_label')}</Label>
            <Textarea
              id="instructions"
              {...errorProps('instructions', errors.instructions)}
              {...register('instructions')}
              placeholder={t('recipe_form.instructions_placeholder')}
              rows={6}
            />
            {errors.instructions && (
              <p id="instructions-error" role="alert" className="text-destructive mt-1.5 text-sm">
                {translateError(t, errors.instructions)}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('recipe_form.summary_header')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-13px space-y-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('recipe_form.total_ingredients')}</span>
                <span className="tnum font-semibold">{fields.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('recipe_form.servings_summary')}</span>
                <span className="tnum font-semibold">{watchedServings}</span>
              </div>
              {watchedPrepTime !== undefined && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {t('recipe_form.prep_time_summary')}
                  </span>
                  <span className="tnum font-semibold">
                    {watchedPrepTime} {t('recipes.prep_time')}
                  </span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3 pt-2">
          <Button
            type="button"
            size="xl"
            variant="outline"
            onClick={() => {
              window.history.back();
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button ref={submitButton} type="submit" size="xl">
            {isSubmitting ? t('product_form.saving') : (submitLabel ?? t('common.save'))}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
