import { productOptions, useDeleteProduct } from '@modules/diet-planner/api/hooks/useProducts';
import { VisibilityBadge } from '@modules/diet-planner/components/VisibilityBadge';
import { unitLabel } from '@modules/diet-planner/unitLabel';
import { deleteErrorMessage } from '@modules/diet-planner/utils/deleteError';
import { macroEnergyShares } from '@modules/diet-planner/utils/macroEnergyShares';
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  PageContainer,
  PageHeader,
  StatusPill,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { useSuspenseQuery } from '@tanstack/react-query';
import { ChevronRight, Package, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useNavigate } from 'react-router-dom';

export default function ProductDetail() {
  const { t, i18n } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: product } = useSuspenseQuery(productOptions(id ?? ''));
  const deleteMutation = useDeleteProduct();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const handleDelete = async () => {
    if (!id) return;
    try {
      await deleteMutation.mutateAsync({ id });
      void navigate('/diet-planner/products');
    } catch (error) {
      toast.error(deleteErrorMessage(error, t, i18n.language));
    }
  };

  if (!product) {
    return (
      <PageContainer>
        <PageHeader title={t('products.title')} />
        <EmptyState
          icon={Package}
          title={t('product_detail.not_found')}
          action={{ label: t('product_detail.back'), href: '/diet-planner/products' }}
        />
      </PageContainer>
    );
  }

  const energy = fmt.energyParts(product.caloriesPer100g);
  const density = fmt.number(product.densityGramsPerMl, { max: 3 });
  const macros = [
    {
      key: 'protein',
      label: t('products.table.protein'),
      grams: product.proteinPer100g,
      colorClass: 'bg-protein',
    },
    {
      key: 'carbs',
      label: t('product_detail.carbohydrates'),
      grams: product.carbsPer100g,
      colorClass: 'bg-carbs',
    },
    {
      key: 'fat',
      label: t('product_detail.fat'),
      grams: product.fatPer100g,
      colorClass: 'bg-fat',
    },
  ] as const;
  const shares = macroEnergyShares({
    protein: product.proteinPer100g,
    carbs: product.carbsPer100g,
    fat: product.fatPer100g,
  });

  const rows = [
    ...macros.map((macro) => ({
      ...macro,
      share: shares ? Math.round(shares[macro.key]) : null,
    })),
    {
      key: 'fiber',
      label: t('product_detail.fiber'),
      grams: product.fiberPer100g,
      colorClass: 'bg-fiber',
      share: null,
    },
  ] as const;

  return (
    <PageContainer className="animate-fade-in flex flex-col gap-5">
      <nav className="text-muted-foreground text-12-5px flex items-center gap-1">
        <Link to="/diet-planner/products" className="hover:text-foreground">
          {t('products.title')}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="text-text-2 font-semibold">{product.name}</span>
      </nav>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-26px font-bold tracking-tight">{product.name}</h1>
          <div className="mt-2 flex items-center gap-2">
            <StatusPill variant="neutral">{unitLabel(product.defaultUnit, t)}</StatusPill>
            <StatusPill variant={product.isOwner ? 'good' : 'neutral'}>
              {product.isOwner ? t('common.you') : t('common.shared')}
            </StatusPill>
            <VisibilityBadge visibility={product.visibility} />
          </div>
        </div>

        {product.canEdit && (
          <div className="flex flex-wrap gap-2.5">
            <Button size="xl" asChild>
              <Link to={`/diet-planner/products/${id ?? ''}/edit`}>
                <Pencil className="size-4" />
                {t('common.edit')}
              </Link>
            </Button>
            <Button
              size="xl"
              variant="outline"
              aria-label={t('common.delete')}
              onClick={() => {
                setDeleteDialogOpen(true);
              }}
            >
              <Trash2 className="text-destructive size-4" />
            </Button>
          </div>
        )}
      </div>

      <div className="gap-18px grid items-start lg:grid-cols-3">
        <Card className="p-22px flex flex-col gap-5 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-15px font-bold">{t('product_detail.nutrition_facts')}</h2>
            <span className="bg-secondary text-text-2 text-11px rounded-full px-2.5 py-1 font-semibold">
              {t('product_detail.per_100g')}
            </span>
          </div>

          <div className="border-border flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b pb-4">
            <span className="text-15px font-semibold">{t('products.table.calories')}</span>
            <span className="numeral text-34px leading-none font-bold">
              <span className="tnum">{product.caloriesPer100g === null ? '—' : energy.amount}</span>
              <span className="text-muted-foreground text-12px ml-1 font-medium">
                {energy.unit}
              </span>
            </span>
          </div>

          {shares ? (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-12-5px font-semibold">
                  {t('product_detail.macro_balance')}
                </span>
                <span className="text-muted-foreground text-11px">
                  {t('product_detail.share_by_energy')}
                </span>
              </div>
              <div
                role="img"
                aria-label={t('product_detail.macro_balance_description', {
                  protein: Math.round(shares.protein),
                  carbs: Math.round(shares.carbs),
                  fat: Math.round(shares.fat),
                })}
                className="bg-track flex h-3 overflow-hidden rounded-full"
              >
                {macros.map((macro) => (
                  <span
                    key={macro.key}
                    aria-hidden="true"
                    className={macro.colorClass}
                    style={{ flexGrow: shares[macro.key] }}
                  />
                ))}
              </div>
            </div>
          ) : null}

          <dl className="divide-border divide-y">
            {rows.map((row) => (
              <div key={row.label} className="flex justify-between gap-4 py-3 text-sm">
                <dt className="inline-flex items-center gap-2 font-medium">
                  <span aria-hidden="true" className={cn('size-2 rounded-full', row.colorClass)} />
                  {row.label}
                </dt>
                <dd className="text-text-2 tnum text-right">
                  {row.grams === null || row.grams === undefined
                    ? '—'
                    : fmt.exactQuantity(row.grams, 'Gram')}
                  {row.share !== null ? (
                    <span className="text-muted-foreground text-12px ml-2">
                      ({fmt.number(row.share)}%)
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>

          {shares ? (
            <p className="text-muted-foreground text-11px leading-relaxed">
              {t('product_detail.macro_balance_note')}
            </p>
          ) : null}
        </Card>

        <Card className="p-22px flex flex-col gap-4">
          <h2 className="text-15px font-bold">{t('product_detail.conversions')}</h2>

          <div>
            <div className="text-muted-foreground text-11px font-semibold uppercase">
              {t('product_detail.default_unit')}
            </div>
            <p className="text-13px mt-0.5">{unitLabel(product.defaultUnit, t)}</p>
          </div>

          {product.densityGramsPerMl ? (
            <div>
              <div className="text-muted-foreground text-11px font-semibold uppercase">
                {t('product_detail.density')}
              </div>
              <p className="tnum text-13px mt-0.5">{density} g/ml</p>
              <p className="text-muted-foreground text-11px mt-1">
                {t('product_detail.density_info', { value: density })}
              </p>
            </div>
          ) : null}

          {product.gramPerPiece ? (
            <div>
              <div className="text-muted-foreground text-11px font-semibold uppercase">
                {t('product_detail.weight_per_piece')}
              </div>
              <p className="tnum text-13px mt-0.5">
                {fmt.exactQuantity(product.gramPerPiece, 'Gram')}
              </p>
              <p className="text-muted-foreground text-11px mt-1">
                {t('product_detail.piece_info', {
                  value: fmt.exactQuantity(product.gramPerPiece, 'Gram'),
                })}
              </p>
            </div>
          ) : null}

          {!product.densityGramsPerMl && !product.gramPerPiece ? (
            <p className="text-muted-foreground text-13px">{t('product_detail.no_conversion')}</p>
          ) : null}
        </Card>
      </div>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('products.delete_dialog.title')}</DialogTitle>
            <DialogDescription>{t('products.delete_dialog.description')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                void handleDelete();
              }}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending
                ? t('products.delete_dialog.deleting')
                : t('products.delete_dialog.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
