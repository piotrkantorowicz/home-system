import { maxAmount } from '@modules/diet-planner/units';

import type { MealEntryDto, UnavailableItem } from '@modules/diet-planner/api/hooks/useMeals';
import type { TFunction } from 'i18next';

/** One line of products eaten, as typed. */
export interface ProductRow {
  id: string;
  productId: string;
  productName: string;
  amount: string;
  unit: string;
}

export const newRow = (): ProductRow => ({
  id: crypto.randomUUID(),
  productId: '',
  productName: '',
  amount: '',
  unit: 'g',
});

export function recordedRows(meal: Pick<MealEntryDto, 'actualProducts'>): ProductRow[] {
  return meal.actualProducts.map((p) => ({
    id: p.id,
    productId: p.productId,
    productName: p.productName,
    amount: String(p.amount),
    unit: p.unit,
  }));
}

/** What the rows say so far: which can be sent, and what is wrong with the others. */
export function readRows(rows: ProductRow[], t: TFunction) {
  const complete = rows.filter((r) => r.productId !== '' && Number(r.amount) > 0);
  // Several products can share a name, such as other people's private ones: then the row says which.
  const rowName = (row: ProductRow) =>
    complete.some((r) => r !== row && r.productName === row.productName)
      ? t('override_dialog.product_row', { number: rows.indexOf(row) + 1 })
      : row.productName;
  const tooLarge = complete.find((r) => Number(r.amount) > maxAmount(r.unit));

  return {
    products: complete.map((r) => ({
      productId: r.productId,
      amount: Number(r.amount),
      unit: r.unit,
    })),
    /** Something was typed that would not be sent: a name without a pick, or a product without an amount. */
    isIncomplete: rows.some(
      (r) => !complete.includes(r) && (r.productName.trim() !== '' || r.amount !== ''),
    ),
    tooLargeText:
      tooLarge &&
      `${rowName(tooLarge)}: ${t('form_errors.max_value', { max: maxAmount(tooLarge.unit) })}`,
    /** The product that a refused save names; `undefined` when no row has it. */
    unavailableName: ({ id }: UnavailableItem) => {
      const row = complete.find((r) => r.productId === id);
      // The same product on two rows needs no number: both have to go.
      const isAmbiguous = complete.some(
        (r) => r.productId !== id && r.productName === row?.productName,
      );
      return row && (isAmbiguous ? rowName(row) : row.productName);
    },
  };
}
