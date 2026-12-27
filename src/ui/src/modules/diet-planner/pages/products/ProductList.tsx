import {
  type ProductSortKey,
  productOptions,
  useDeleteProduct,
  useProducts,
} from '@modules/diet-planner/api/hooks/useProducts';
import { VisibilityBadge } from '@modules/diet-planner/components/VisibilityBadge';
import { useListLocation } from '@modules/diet-planner/hooks/useListLocation';
import { unitLabel } from '@modules/diet-planner/unitLabel';
import { deleteErrorMessage } from '@modules/diet-planner/utils/deleteError';
import { canWriteLibrary } from '@modules/diet-planner/utils/householdAccess';
import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  PageContainer,
  Pagination,
  SegmentedControl,
  Skeleton,
} from '@shared/components/ui';
import { Select } from '@shared/components/ui/Select';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { usePageInRange } from '@shared/hooks/usePageInRange';
import { cn } from '@shared/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  MoreVertical,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

interface Row {
  id: string;
  name: string;
  caloriesPer100g: number | null;
  proteinPer100g: number | null;
  carbsPer100g: number | null;
  fatPer100g: number | null;
  fiberPer100g?: number | null;
  densityGramsPerMl?: number | null;
  defaultUnit: string;
  visibility: string;
  canEdit: boolean;
}

function isIncomplete(p: Row): boolean {
  return (
    p.caloriesPer100g === null ||
    p.proteinPer100g === null ||
    p.carbsPer100g === null ||
    p.fatPer100g === null
  );
}

type Filter = 'all' | 'mine' | 'incomplete';

const COLUMN_LABEL: Record<ProductSortKey, string> = {
  name: 'name',
  calories: 'calories',
  protein: 'protein',
  carbs: 'carbs',
  fat: 'fat',
  fiber: 'fiber',
};

const SORT_KEYS: ProductSortKey[] = ['name', 'calories', 'protein', 'carbs', 'fat', 'fiber'];

const MACROS = [
  { key: 'protein', field: 'proteinPer100g' },
  { key: 'carbs', field: 'carbsPer100g' },
  { key: 'fat', field: 'fatPer100g' },
  { key: 'fiber', field: 'fiberPer100g' },
] as const;

export default function ProductList() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const canCreate = canWriteLibrary(useHousehold().myRole);
  const {
    params,
    search,
    debouncedSearch,
    page,
    pageSize,
    setPage,
    replacePage,
    setPageSize,
    setSearch,
    update,
  } = useListLocation();
  const fmt = useFormat();
  const filter: Filter =
    params.get('filter') === 'mine' || params.get('filter') === 'incomplete'
      ? (params.get('filter') as Filter)
      : 'all';
  const sortParam = params.get('sort') as ProductSortKey | null;
  const sortBy: ProductSortKey = sortParam && SORT_KEYS.includes(sortParam) ? sortParam : 'name';
  const sortDescending = params.get('dir') === 'desc';
  // Changing sort or filter always returns to page 1.
  const setSort = (key: ProductSortKey) => {
    const descending = key === sortBy && !sortDescending;
    update({
      sort: key === 'name' ? null : key,
      dir: descending ? 'desc' : null,
      page: null,
    });
  };
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  // Warm the detail cache on intent so the detail / edit page renders without suspending.
  // Best-effort: a failed prefetch is swallowed, the page itself surfaces the error.
  const prefetchProduct = (id: string) => {
    queryClient.query(productOptions(id)).catch(() => undefined);
  };

  const listQuery = useProducts({
    search: debouncedSearch,
    onlyMine: filter === 'mine',
    onlyIncomplete: filter === 'incomplete',
    sortBy,
    sortDescending,
    page,
    pageSize,
  });
  // Undefined in every error, so that no count, row or page number stays beside it.
  const data = loadFailed(listQuery) ? undefined : listQuery.data;
  const pastEnd = usePageInRange({
    page,
    pageSize,
    data,
    isFetching: listQuery.isFetching,
    isPlaceholderData: listQuery.isPlaceholderData,
    goToPage: replacePage,
  });
  const deleteMutation = useDeleteProduct();

  const rows = (data?.items ?? []) as Row[];
  const hasFilters = !!search || filter !== 'all';

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await deleteMutation.mutateAsync({ id: deleteId });
      setDeleteId(null);
    } catch (error) {
      toast.error(deleteErrorMessage(error, t, i18n.language));
    }
  };

  return (
    <PageContainer className="animate-fade-in flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-26px font-bold">{t('products.title')}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {data ? t('products.subtitle_per100', { count: data.totalCount }) : '\u00a0'}
          </p>
        </div>
        {canCreate ? (
          <Button size="xl" asChild>
            <Link to="/diet-planner/products/new">
              <Plus className="size-4" />
              {t('products.add_product')}
            </Link>
          </Button>
        ) : null}
      </div>

      {/* Filter strip */}
      <div className="border-border bg-card rounded-18px @container flex flex-wrap items-center gap-2.5 border p-3.5">
        <div className="bg-secondary border-input focus-within:ring-primary h-38px min-w-180px rounded-12px flex flex-1 items-center gap-2 border px-3 focus-within:ring-2 max-md:h-11">
          <Search className="text-muted-foreground size-15px shrink-0" strokeWidth={2} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            placeholder={t('products.search_placeholder')}
            aria-label={t('products.search_placeholder')}
            className="text-foreground placeholder:text-muted-foreground text-13px h-full w-full bg-transparent outline-none"
          />
        </div>

        <SegmentedControl
          className="w-full *:grow @xl:w-auto"
          label={t('products.filter_label')}
          value={filter}
          onChange={(value) => {
            update({ filter: value === 'all' ? null : value, page: null });
          }}
          options={[
            { value: 'all', label: t('products.filter_all') },
            { value: 'mine', label: t('products.only_mine') },
            { value: 'incomplete', label: t('products.filter_incomplete') },
          ]}
        />
      </div>

      {loadFailed(listQuery) ? (
        <LoadError queries={[listQuery]} />
      ) : listQuery.isPending || pastEnd ? (
        <Skeleton className="h-420px rounded-22px w-full" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Package}
          title={t('products.no_products_found')}
          description={hasFilters ? t('products.adjust_search') : t('products.start_creating')}
          action={
            hasFilters
              ? {
                  label: t('products.clear_filters'),
                  onClick: () => {
                    update({ search: null, filter: null, page: null });
                  },
                }
              : canCreate
                ? { label: t('products.add_first_product'), href: '/diet-planner/products/new' }
                : undefined
          }
        />
      ) : (
        <div className="@container">
          {/* Rows below 48rem, table from there on; a container query also accounts for the sidebar.
              Names wrap in the table, so that long ones do not push the menu off-screen. */}
          <div className="border-border bg-card rounded-22px hidden max-h-[70vh] overflow-auto border @3xl:block">
            <table className="text-13px w-full min-w-[720px] border-collapse">
              <thead className="bg-secondary text-muted-foreground sticky top-0 z-10">
                <tr>
                  {SORT_KEYS.flatMap((key) => [
                    <th
                      key={key}
                      scope="col"
                      aria-sort={
                        key === sortBy ? (sortDescending ? 'descending' : 'ascending') : 'none'
                      }
                      className={cn(
                        'h-11 px-4 text-xs font-semibold uppercase',
                        key === 'name' ? 'text-left' : 'text-right',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSort(key);
                        }}
                        aria-label={t('products.sort_by', {
                          column: t(`products.table.${COLUMN_LABEL[key]}`),
                        })}
                        className="hover:text-foreground focus-visible:ring-primary inline-flex h-11 items-center gap-1 uppercase focus-visible:ring-2 focus-visible:outline-none"
                      >
                        {t(`products.table.${COLUMN_LABEL[key]}`)}
                        {key === sortBy ? (
                          sortDescending ? (
                            <ArrowDown className="size-3.5" aria-hidden />
                          ) : (
                            <ArrowUp className="size-3.5" aria-hidden />
                          )
                        ) : null}
                      </button>
                    </th>,
                    ...(key === 'name'
                      ? [
                          <th
                            key="unit"
                            scope="col"
                            className="h-11 px-4 text-left text-xs font-semibold uppercase"
                          >
                            {t('products.table.unit')}
                          </th>,
                        ]
                      : []),
                  ])}
                  <th className="w-12" aria-label={t('common.actions')} />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr
                    key={p.id}
                    className="border-border hover:bg-secondary has-[a:focus-visible]:ring-primary relative h-11 border-t has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-inset"
                  >
                    <td className="px-4 py-2">
                      <span className="min-w-100px flex flex-wrap items-center gap-x-2 gap-y-1">
                        <ProductName
                          product={p}
                          onIntent={() => {
                            prefetchProduct(p.id);
                          }}
                        />
                      </span>
                    </td>
                    <td className="text-text-2 px-4">
                      <ProductUnit product={p} />
                    </td>
                    <td className="tnum px-4 text-right">{fmt.energy(p.caloriesPer100g)}</td>
                    <td className="tnum px-4 text-right">{fmt.grams(p.proteinPer100g)}</td>
                    <td className="tnum px-4 text-right">{fmt.grams(p.carbsPer100g)}</td>
                    <td className="tnum px-4 text-right">{fmt.grams(p.fatPer100g)}</td>
                    <td className="tnum px-4 text-right">{fmt.grams(p.fiberPer100g)}</td>
                    <td className="px-2">
                      <RowMenu
                        product={p}
                        onDelete={() => {
                          setDeleteId(p.id);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 @3xl:hidden">
            <div className="flex items-center justify-end gap-2">
              <label className="text-text-2 text-label flex items-center gap-2">
                {t('products.sort_label')}
                <Select
                  className="h-11 w-auto pr-9"
                  value={sortBy}
                  onChange={(e) => {
                    setSort(e.target.value as ProductSortKey);
                  }}
                >
                  {SORT_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {t(`products.table.${COLUMN_LABEL[key]}`)}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                variant="outline"
                className="size-11 p-0"
                aria-label={t('products.sort_descending')}
                aria-pressed={sortDescending}
                onClick={() => {
                  setSort(sortBy);
                }}
              >
                {sortDescending ? (
                  <ArrowDown className="size-4" aria-hidden />
                ) : (
                  <ArrowUp className="size-4" aria-hidden />
                )}
              </Button>
            </div>
            <ul
              aria-label={t('products.title')}
              className="border-border bg-card divide-border rounded-22px divide-y border"
            >
              {rows.map((p) => (
                <li
                  key={p.id}
                  className="has-[a:focus-visible]:ring-primary relative flex items-center gap-2 py-2 pr-2 pl-4 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-inset"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="text-body flex flex-wrap items-center gap-x-2 gap-y-1">
                      <ProductName
                        product={p}
                        onIntent={() => {
                          prefetchProduct(p.id);
                        }}
                      />
                      <span className="text-text-2 text-label">
                        <ProductUnit product={p} />
                      </span>
                    </div>
                    <div className="tnum text-text-2 text-label flex flex-wrap gap-x-3">
                      {MACROS.map(({ key, field }) => (
                        <span key={key} className="whitespace-nowrap">
                          <span aria-hidden="true">{t(`nutrition_page.abbr_${key}`)}</span>
                          <span className="sr-only">{t(`products.table.${key}`)}</span>{' '}
                          {fmt.grams(p[field])}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="tnum text-body font-semibold whitespace-nowrap">
                    {fmt.energy(p.caloriesPer100g)}
                  </span>
                  <RowMenu
                    product={p}
                    onDelete={() => {
                      setDeleteId(p.id);
                    }}
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {data && !pastEnd ? (
        <Pagination
          page={page}
          pageSize={pageSize}
          totalCount={data.totalCount}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      ) : null}

      <Dialog
        open={deleteId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('products.delete_dialog.title')}</DialogTitle>
            <DialogDescription>{t('products.delete_dialog.description')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleteId(null);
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

function IncompleteBadge({ label }: { label: string }) {
  return (
    <span className="rounded-6px text-10px text-warning bg-warning-soft px-1.5 py-0.5 font-bold">
      {label}
    </span>
  );
}

function ProductName({ product, onIntent }: { product: Row; onIntent: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <Link
        to={`/diet-planner/products/${product.id}`}
        className="min-w-0 font-semibold wrap-anywhere after:absolute after:inset-0 focus:outline-none"
        onMouseEnter={onIntent}
        onFocus={onIntent}
      >
        {product.name}
      </Link>
      {isIncomplete(product) ? <IncompleteBadge label={t('products.incomplete_badge')} /> : null}
      {product.visibility !== 'Household' ? (
        <VisibilityBadge visibility={product.visibility} />
      ) : null}
    </>
  );
}

function ProductUnit({ product }: { product: Row }) {
  const { t } = useTranslation();
  const noDensity = product.defaultUnit === 'ml' && (product.densityGramsPerMl ?? null) === null;
  return (
    <span title={noDensity ? t('products.no_density') : undefined}>
      {unitLabel(product.defaultUnit, t)}
      {noDensity ? (
        <>
          <span aria-hidden> *</span>
          <span className="sr-only">{t('products.no_density')}</span>
        </>
      ) : null}
    </span>
  );
}

function RowMenu({ product, onDelete }: { product: Row; onDelete: () => void }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('common.actions')}
          className="text-muted-foreground hover:text-foreground rounded-10px relative z-10 grid size-11 place-items-center"
        >
          <MoreVertical className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to={`/diet-planner/products/${product.id}`}>{t('common.view')}</Link>
        </DropdownMenuItem>
        {product.canEdit ? (
          <>
            <DropdownMenuItem asChild>
              <Link to={`/diet-planner/products/${product.id}/edit`}>
                <Pencil className="size-4" />
                {t('common.edit')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={onDelete}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="size-4" />
              {t('common.delete')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
