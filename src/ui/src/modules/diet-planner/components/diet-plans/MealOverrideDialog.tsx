import {
  type OverrideMealEntryRequest,
  useOverrideMeal,
} from '@modules/diet-planner/api/hooks/useMeals';
import { UnitOptions } from '@modules/diet-planner/components/UnitOptions';
import { maxAmount } from '@modules/diet-planner/units';
import { Button } from '@shared/components/ui/Button';
import {
  Dialog,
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
  mealEntryId: string;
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

export function MealOverrideDialog({ open, onClose, mealEntryId }: MealOverrideDialogProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const overrideMutation = useOverrideMeal();

  const [recipe, setRecipe] = useState(NO_RECIPE);
  const [productRows, setProductRows] = useState<ProductRow[]>([]);

  const products = productRows.filter((r) => r.productId !== '' && Number(r.amount) > 0);
  // Something was typed that would not be sent: a name without a pick, or a product without an amount.
  const isIncomplete =
    (recipe.id === '' && recipe.name.trim() !== '') ||
    productRows.some(
      (r) => !products.includes(r) && (r.productName.trim() !== '' || r.amount !== ''),
    );
  const tooLarge = products.find((r) => Number(r.amount) > maxAmount(r.unit));
  const isValid = !isIncomplete && !tooLarge && (recipe.id !== '' || products.length > 0);

  const reset = () => {
    setRecipe(NO_RECIPE);
    setProductRows([]);
  };

  const handleClose = () => {
    reset();
    onClose();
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
      await overrideMutation.mutateAsync({ id: mealEntryId, data: body });
      toast.success(t('calendar.meal_action_success.override'));
      handleClose();
    } catch {
      toast.error(t('calendar.meal_action_error.override'));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) handleClose();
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
              <Label>{t('override_dialog.add_products.heading')}</Label>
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
            {productRows.map((row) => (
              <div key={row.id} className="flex items-start gap-2">
                <div className="flex-1">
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
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  className="w-20"
                  aria-invalid={Number(row.amount) > maxAmount(row.unit)}
                  placeholder={t('override_dialog.amount')}
                  value={row.amount}
                  onChange={(e) => {
                    setProductRows((rows) =>
                      rows.map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r)),
                    );
                  }}
                />
                <Select
                  className="w-32"
                  aria-label={t('override_dialog.unit')}
                  value={row.unit}
                  onChange={(e) => {
                    setProductRows((rows) =>
                      rows.map((r) => (r.id === row.id ? { ...r, unit: e.target.value } : r)),
                    );
                  }}
                >
                  <UnitOptions />
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setProductRows((rows) => rows.filter((r) => r.id !== row.id));
                  }}
                  aria-label="remove"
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
                  ? `${tooLarge.productName}: ${t('form_errors.max_value', { max: maxAmount(tooLarge.unit) })}`
                  : t('override_dialog.validation.empty')}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={overrideMutation.isPending}>
            {t('override_dialog.cancel')}
          </Button>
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
