import { UnitOptions } from '@modules/diet-planner/components/UnitOptions';
import { maxAmount } from '@modules/diet-planner/units';
import { Button } from '@shared/components/ui/Button';
import { Input } from '@shared/components/ui/Input';
import { Label } from '@shared/components/ui/Label';
import { Select } from '@shared/components/ui/Select';
import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ProductPicker } from './ProductPicker';
import { newRow, type ProductRow } from './productRows';

export interface EatenProductRowsProps {
  heading: string;
  rows: ProductRow[];
  onChange: (update: (rows: ProductRow[]) => ProductRow[]) => void;
  /** While saving: an error names a row by its number, which must still be the same after the save. */
  isSaving: boolean;
}

/** The products eaten, one row each with an amount and a unit. */
export function EatenProductRows({ heading, rows, onChange, isSaving }: EatenProductRowsProps) {
  const { t } = useTranslation();
  const change = (id: string, patch: Partial<ProductRow>) => {
    onChange((current) => current.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{heading}</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            onChange((current) => [...current, newRow()]);
          }}
        >
          <Plus className="mr-1 h-4 w-4" />
          {t('override_dialog.add_products.add_button')}
        </Button>
      </div>
      {rows.map((row, index) => (
        <div
          key={row.id}
          role="group"
          aria-label={t('override_dialog.product_row', { number: index + 1 })}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="min-w-40 flex-1 space-y-1">
            <Label htmlFor={`override-product-${row.id}`}>{t('override_dialog.product')}</Label>
            <ProductPicker
              id={`override-product-${row.id}`}
              value={{ id: row.productId, name: row.productName }}
              onChange={(product) => {
                change(row.id, { productId: product.id, productName: product.name });
              }}
            />
          </div>
          <div className="w-20 space-y-1">
            <Label htmlFor={`override-amount-${row.id}`}>{t('override_dialog.amount')}</Label>
            <Input
              id={`override-amount-${row.id}`}
              type="number"
              step="any"
              min="0"
              aria-invalid={Number(row.amount) > maxAmount(row.unit)}
              value={row.amount}
              onChange={(e) => {
                change(row.id, { amount: e.target.value });
              }}
            />
          </div>
          <div className="w-32 space-y-1">
            <Label htmlFor={`override-unit-${row.id}`}>{t('override_dialog.unit')}</Label>
            <Select
              id={`override-unit-${row.id}`}
              value={row.unit}
              onChange={(e) => {
                change(row.id, { unit: e.target.value });
              }}
            >
              <UnitOptions current={row.unit} />
            </Select>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={isSaving}
            onClick={() => {
              onChange((current) => current.filter((r) => r.id !== row.id));
            }}
            aria-label={t('override_dialog.remove_product', { number: index + 1 })}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
    </section>
  );
}
