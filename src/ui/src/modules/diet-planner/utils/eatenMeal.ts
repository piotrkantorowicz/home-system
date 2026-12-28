import type { MealEntryDto } from '../api/hooks/useMeals';

type EatenMeal = Pick<MealEntryDto, 'status' | 'recipeName' | 'actualRecipe' | 'actualProducts'>;
type FormatQuantity = (amount: number, unit: string) => string;

/** Something other than the plan was recorded for this meal. */
export function isReplaced(meal: EatenMeal): boolean {
  return meal.status === 'Modified' && (!!meal.actualRecipe || meal.actualProducts.length > 0);
}

/** The recorded products with their amounts, `Banana (2 pcs), Yogurt (100 g)`. */
export function eatenProductsText(meal: EatenMeal, quantity: FormatQuantity): string {
  if (meal.status !== 'Modified') return '';
  return meal.actualProducts
    .map((p) => `${p.productName} (${quantity(Number(p.amount), p.unit)})`)
    .join(', ');
}

/** What was eaten: the replacement recipe and products, or else the planned recipe. */
export function eatenName(meal: EatenMeal, quantity: FormatQuantity): string {
  if (!isReplaced(meal)) return meal.actualRecipe?.name ?? meal.recipeName ?? '';
  return [meal.actualRecipe?.name, eatenProductsText(meal, quantity)].filter(Boolean).join(', ');
}
