import type { components } from '../api/generated/schema';
import type { useFormat } from '@shared/hooks/useFormat';
import type { TFunction } from 'i18next';

export type ImportIssue = Pick<
  components['schemas']['ValidationIssueDto'],
  'code' | 'message' | 'values'
>;

/**
 * The findings that have a sentence of their own (`import_wizard.issues`), with the values it cannot do
 * without. A date or a meal type that the file leaves out is shown as an empty name. The server also has
 * codes for its strict mode and for notes, which the wizard never shows.
 */
const NEEDS = {
  ProductNameMissing: [],
  ProductNameTooLong: ['max'],
  ProductValueNegative: ['name', 'fields', 'value'],
  ProductValueTooHigh: ['name', 'value', 'fields', 'max'],
  ProductValueNotPositive: ['name', 'fields'],
  ProductUnitUnsupported: ['unit', 'name'],
  ProductPieceWeightMissing: ['name'],
  ProductRepeated: ['name'],
  ProductNotFound: ['name'],
  ProductAmbiguous: ['value', 'name'],
  ProductReusedUnchanged: ['name', 'fields'],
  RecipeNameMissing: [],
  RecipeNameTooLong: ['max'],
  RecipeServingsNotPositive: ['name'],
  RecipeServingsTooHigh: ['name', 'max'],
  RecipePrepTimeNegative: ['name'],
  RecipeWithoutIngredients: ['name'],
  RecipeRepeated: ['name'],
  RecipeNotFound: ['name'],
  RecipeAmbiguous: ['value', 'name'],
  RecipeReusedUnchanged: ['name', 'fields'],
  IngredientNameMissing: ['position', 'recipe'],
  IngredientAmountAssumed: ['name', 'recipe', 'value'],
  IngredientAmountNotPositive: ['name', 'recipe'],
  IngredientAmountTooHigh: ['name', 'recipe', 'max', 'unit'],
  IngredientUnitMissing: ['name', 'recipe'],
  IngredientUnitUnsupported: ['unit', 'name', 'recipe'],
  IngredientRepeated: ['recipe', 'name'],
  ScheduleCreated: ['slots'],
  ScheduleFull: ['max', 'slots'],
  DateInvalid: [],
  MealServingsNotPositive: ['date'],
  MealServingsTooHigh: ['date', 'max'],
  MealTypeMovedToOther: ['date', 'slots'],
  MealRecipeMissing: ['position', 'date'],
  SlotOccupiedAddsMeal: ['name', 'date'],
} satisfies Record<string, readonly (keyof ImportIssue['values'])[]>;

/** The fields of the import file that have a name of their own (`import_wizard.issue_fields`). */
const FIELDS: ReadonlySet<string> = new Set([
  'caloriesPer100g',
  'proteinPer100g',
  'carbsPer100g',
  'fatPer100g',
  'fiberPer100g',
  'unit',
  'densityGramsPerMl',
  'gramPerPiece',
  'servings',
  'ingredients',
]);

/** A limit or a number from the file is shown as it is, not rounded. */
const EXACT = { max: 6 };

const isKnown = (code: string): code is keyof typeof NEEDS => Object.hasOwn(NEEDS, code);

/** A finding of the import check in the app language, or as the server wrote it when this version does not know it. */
export function importIssueText(
  { code, values, message }: ImportIssue,
  t: TFunction,
  fmt: Pick<ReturnType<typeof useFormat>, 'date' | 'number' | 'unit'>,
): string {
  if (!isKnown(code)) return message;
  if (NEEDS[code].some((key) => (values[key] ?? null) === null)) return message;
  const fields = values.fields ?? [];
  if (fields.some((field) => !FIELDS.has(field))) return message;

  return t(`import_wizard.issues.${code}`, {
    name: values.name ?? '',
    recipe: values.recipe,
    date: fmt.date(values.date),
    unit: values.unit,
    unitLabel: fmt.unit(values.unit ?? ''),
    position: values.position,
    value: fmt.number(Number(values.value), EXACT),
    max: fmt.number(Number(values.max), EXACT),
    fields: fields.map((field) => t(`import_wizard.issue_fields.${field}`)).join(', '),
    slots: values.slots?.join(', '),
  });
}
