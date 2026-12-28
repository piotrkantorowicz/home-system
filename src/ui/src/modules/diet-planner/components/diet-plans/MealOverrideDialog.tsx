import {
  type MealEntryDto,
  type OverrideMealEntryRequest,
  type UnavailableItem,
  useOverrideMeal,
} from '@modules/diet-planner/api/hooks/useMeals';
import { UnitOptions } from '@modules/diet-planner/components/UnitOptions';
import { maxAmount } from '@modules/diet-planner/units';
import { saveErrorKey } from '@shared/api/httpError';
import { Button } from '@shared/components/ui/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/Dialog';
import { Input } from '@shared/components/ui/Input';
import { Label } from '@shared/components/ui/Label';
import { Select } from '@shared/components/ui/Select';
import { useToast } from '@shared/context/ToastContext';
import { Loader2, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ProductPicker } from './ProductPicker';
import { RecipePicker } from './RecipePicker';

import type { PickedItem } from './pickers';

const NO_RECIPE: PickedItem = { id: '', name: '' };

export interface MealOverrideDialogProps {
  open: boolean;
  onClose: () => void;
  /** The entry as it is now: a modified one opens with what was recorded. */
  meal: Pick<MealEntryDto, 'id' | 'status' | 'actualRecipe' | 'actualProducts'>;
}

interface ProductRow {
  id: string;
  productId: string;
  productName: string;
  amount: string;
  unit: string;
}

const newRow = (): ProductRow => ({
  id: crypto.randomUUID(),
  productId: '',
  productName: '',
  amount: '',
  unit: 'g',
});

function savedRows(meal: MealOverrideDialogProps['meal']): ProductRow[] {
  if (meal.status !== 'Modified') return [];
  return meal.actualProducts.map((p) => ({
    id: p.id,
    productId: p.productId,
    productName: p.productName,
    amount: String(p.amount),
    unit: p.unit,
  }));
}

export function MealOverrideDialog({ open, onClose, meal }: MealOverrideDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const overrideMutation = useOverrideMeal();

  const [recipe, setRecipe] = useState(
    meal.status === 'Modified' && meal.actualRecipe
      ? { id: meal.actualRecipe.id, name: meal.actualRecipe.name }
      : NO_RECIPE,
  );
  const [productRows, setProductRows] = useState(() => savedRows(meal));
  const [initial] = useState(() => JSON.stringify([recipe, productRows]));

  const products = productRows.filter((r) => r.productId !== '' && Number(r.amount) > 0);
  // Something was typed that would not be sent: a name without a pick, or a product without an amount.
  const isIncomplete =
    (recipe.id === '' && recipe.name.trim() !== '') ||
    productRows.some(
      (r) => !products.includes(r) && (r.productName.trim() !== '' || r.amount !== ''),
    );
  const tooLarge = products.find((r) => Number(r.amount) > maxAmount(r.unit));
  // Several products can share a name, such as other people's private ones: then the row says which.
  const rowName = (row: ProductRow) =>
    products.some((r) => r !== row && r.productName === row.productName)
      ? t('override_dialog.product_row', { number: productRows.indexOf(row) + 1 })
      : row.productName;
  const isValid = !isIncomplete && !tooLarge && (recipe.id !== '' || products.length > 0);

  const unavailableText = ({ kind, id, hidden }: UnavailableItem) => {
    const row = products.find((r) => r.productId === id);
    // The same product on two rows needs no number: both have to go.
    const isAmbiguous = products.some(
      (r) => r.productId !== id && r.productName === row?.productName,
    );
    const productName = row && (isAmbiguous ? rowName(row) : row.productName);
    const isHidden = hidden === true || (meal.actualRecipe?.id === id && meal.actualRecipe.hidden);
    const name = kind === 'product' ? productName : isHidden ? undefined : recipe.name;
    return name
      ? t('override_dialog.unavailable.named', { name })
      : t(`override_dialog.unavailable.${kind}`);
  };

  const handleSubmit = async () => {
    const body: OverrideMealEntryRequest = {
      actualRecipeId: recipe.id === '' ? null : recipe.id,
      actualProducts: products.map((r) => ({
        productId: r.productId,
        amount: Number(r.amount),
        unit: r.unit,
      })),
    };

    try {
      await overrideMutation.mutateAsync({ id: meal.id, data: body });
      toast.success(t('calendar.meal_action_success.override'));
      onClose();
    } catch (error) {
      const { unavailable } = error as { unavailable?: UnavailableItem };
      toast.error(
        unavailable
          ? unavailableText(unavailable)
          : t(saveErrorKey(error, 'calendar.meal_action_error.override')),
      );
    }
  };

  return (
    <Dialog
      open={open}
      unsaved={JSON.stringify([recipe, productRows]) !== initial && !overrideMutation.isPending}
      onOpenChange={(v) => {
        // Closed while saving, it could be reopened with the old entry and then closed by this save.
        if (!v && !overrideMutation.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-w-lg"
        // Focusing the recipe field would open its list over the rest of the dialog.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('override_dialog.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('override_dialog.title')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section className="space-y-2">
            <Label htmlFor="override-recipe">{t('override_dialog.replace_recipe.heading')}</Label>
            <RecipePicker
              id="override-recipe"
              listLabel={t('override_dialog.replace_recipe.heading')}
              placeholder={t('override_dialog.replace_recipe.placeholder')}
              value={recipe}
              onChange={setRecipe}
            />
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">{t('override_dialog.add_products.heading')}</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setProductRows((rows) => [...rows, newRow()]);
                }}
              >
                <Plus className="mr-1 h-4 w-4" />
                {t('override_dialog.add_products.add_button')}
              </Button>
            </div>
            {productRows.map((row, index) => (
              <div
                key={row.id}
                role="group"
                aria-label={t('override_dialog.product_row', { number: index + 1 })}
                className="flex flex-wrap items-end gap-2"
              >
                <div className="min-w-40 flex-1 space-y-1">
                  <Label htmlFor={`override-product-${row.id}`}>
                    {t('override_dialog.product')}
                  </Label>
                  <ProductPicker
                    id={`override-product-${row.id}`}
                    value={{ id: row.productId, name: row.productName }}
                    onChange={(product) => {
                      setProductRows((rows) =>
                        rows.map((r) =>
                          r.id === row.id
                            ? { ...r, productId: product.id, productName: product.name }
                            : r,
                        ),
                      );
                    }}
                  />
                </div>
                <div className="w-20 space-y-1">
                  <Label htmlFor={`override-amount-${row.id}`}>{t('override_dialog.amount')}</Label>
                  <Input
                    id={`override-amount-${row.id}`}
                    type="number"
                    step="0.1"
                    min="0"
                    aria-invalid={Number(row.amount) > maxAmount(row.unit)}
                    value={row.amount}
                    onChange={(e) => {
                      setProductRows((rows) =>
                        rows.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r)),
                      );
                    }}
                  />
                </div>
                <div className="w-32 space-y-1">
                  <Label htmlFor={`override-unit-${row.id}`}>{t('override_dialog.unit')}</Label>
                  <Select
                    id={`override-unit-${row.id}`}
                    value={row.unit}
                    onChange={(e) => {
                      setProductRows((rows) =>
                        rows.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r)),
                      );
                    }}
                  >
                    <UnitOptions current={row.unit} />
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  // An error names a row by its number, which must still be the same after the save.
                  disabled={overrideMutation.isPending}
                  onClick={() => {
                    setProductRows((rows) => rows.filter((r) => r.id !== row.id));
                  }}
                  aria-label={t('override_dialog.remove_product', { number: index + 1 })}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </section>

          {/* Always there: a live region that appears together with its text may not be read out. */}
          <p role="status" className="text-muted-foreground text-xs">
            {isValid
              ? null
              : isIncomplete
                ? t('override_dialog.validation.incomplete')
                : tooLarge
                  ? `${rowName(tooLarge)}: ${t('form_errors.max_value', { max: maxAmount(tooLarge.unit) })}`
                  : t('override_dialog.validation.empty')}
          </p>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={overrideMutation.isPending}>
              {t('override_dialog.cancel')}
            </Button>
          </DialogClose>
          <Button
            onClick={() => void handleSubmit()}
            disabled={!isValid || overrideMutation.isPending}
          >
            {overrideMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t('common.saving')}
              </>
            ) : (
              t('override_dialog.submit')
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
