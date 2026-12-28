import {
  rowKey,
  toCheck,
  useLocalShoppingChecks,
} from '@modules/diet-planner/api/hooks/useLocalShoppingChecks';
import {
  applyCheck,
  useClearShoppingChecks,
  useSetShoppingCheck,
  useShoppingList,
} from '@modules/diet-planner/api/hooks/useShoppingList';
import { useHousehold } from '@modules/household';
import { isForbidden, loadFailed, saveErrorKey } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Button,
  Checkbox,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Label,
  PageContainer,
  PageHeader,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useOnline } from '@shared/hooks/useOnline';
import { usePreferences } from '@shared/hooks/usePreferences';
import { cn } from '@shared/lib/utils';
import { CalendarDays, Clipboard, Download, Ellipsis, FileJson, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { mealAccess } from '../utils/householdAccess';
import { shoppingRanges } from '../utils/week';

import type { DateRange } from '../utils/week';
import type { ShoppingListItemDto } from '@modules/diet-planner/api/hooks/useShoppingList';

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function csvEscape(value: string) {
  if (value.includes('"') || value.includes(',') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export default function ShoppingList() {
  const { t } = useTranslation();
  const toast = useToast();
  const { quantity, quantityParts, dayRange } = useFormat();
  const { prefs } = usePreferences();
  const { household, myRole, myPersonId } = useHousehold();
  // The server lets those tick who may plan their own meals.
  const canTick = mealAccess(myRole, myPersonId ?? undefined, undefined).canPlan;
  const Row = canTick ? 'label' : 'div';
  const online = useOnline();
  const ranges = shoppingRanges(new Date(), prefs.weekStart);

  const [draftFrom, setDraftFrom] = useState(ranges.initial.from);
  const [draftTo, setDraftTo] = useState(ranges.initial.to);
  const [appliedRange, setAppliedRange] = useState(ranges.initial);
  const [rangeOpen, setRangeOpen] = useState(false);

  const listQuery = useShoppingList(appliedRange);
  const data = loadFailed(listQuery) ? undefined : listQuery.data;
  const setCheck = useSetShoppingCheck(appliedRange);
  const clearChecks = useClearShoppingChecks(appliedRange);

  const local = useLocalShoppingChecks(household?.id ?? 'none', appliedRange.from, appliedRange.to);
  // A check that did not reach the API stays visible and marked; `ShoppingCheckSync` sends it later.
  const items = (data ?? []).map((i) => {
    const kept = local.checks[rowKey(i.productId, i.unit)];
    return kept === undefined
      ? { ...i, isLocal: false }
      : { ...applyCheck(i, toCheck(kept)), isLocal: true };
  });

  const todo = items.filter((i) => !i.isChecked);
  const bought = items.filter((i) => i.isChecked);
  const rangeInvalid = !draftFrom || !draftTo || draftFrom > draftTo;

  const applyRange = (range: DateRange) => {
    setDraftFrom(range.from);
    setDraftTo(range.to);
    setAppliedRange(range);
    setRangeOpen(false);
  };

  const handleApply = () => {
    if (!rangeInvalid) applyRange({ from: draftFrom, to: draftTo });
  };

  const toggle = (item: ShoppingListItemDto, isChecked: boolean) => {
    const covered = isChecked
      ? { amount: Number(item.totalAmount), eatenAmount: Number(item.eatenAmount ?? 0) }
      : undefined;
    setCheck
      .mutateAsync({ productId: item.productId, unit: item.unit, isChecked, ...covered })
      .then(
        () => {
          local.clear(item.productId, item.unit);
        },
        (error: unknown) => {
          // It would be refused again, so it is not kept for later.
          if (isForbidden(error)) {
            local.clear(item.productId, item.unit);
            toast.error(t('common.forbidden_action'));
            return;
          }
          local.set(item.productId, item.unit, covered ?? false);
          // Offline, the banner and the mark on the row say it already.
          if (navigator.onLine) toast.error(t('shopping_list.saved_locally_toast'));
        },
      );
  };

  const uncheckAll = () => {
    clearChecks.mutate(undefined, {
      onSuccess: () => {
        local.clearAll();
      },
      onError: (error) => {
        toast.error(t(saveErrorKey(error, 'shopping_list.check_failed')));
      },
    });
  };

  const handleCopy = async () => {
    if (todo.length === 0) return;
    const text = todo
      .map((item) => `${item.productName} — ${quantity(Number(item.totalAmount), item.unit)}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('shopping_list.copied'));
    } catch {
      toast.error(t('shopping_list.copy_failed'));
    }
  };

  const handleExportCsv = () => {
    if (todo.length === 0) return;
    const header = [
      t('shopping_list.product'),
      t('shopping_list.amount'),
      t('shopping_list.unit'),
    ].join(',');
    const rows = todo.map((item) => {
      const { amount, unit } = quantityParts(Number(item.totalAmount), item.unit);
      return [item.productName, amount, unit].map(csvEscape).join(',');
    });
    downloadBlob(
      `shopping-list-${appliedRange.from}_${appliedRange.to}.csv`,
      [header, ...rows].join('\n'),
      'text/csv;charset=utf-8',
    );
  };

  const handleExportJson = () => {
    if (items.length === 0) return;
    downloadBlob(
      `shopping-list-${appliedRange.from}_${appliedRange.to}.json`,
      JSON.stringify({ from: appliedRange.from, to: appliedRange.to, items }, null, 2),
      'application/json',
    );
  };

  /** How much was already bought, when the plan now needs more than that. */
  const partlyBought = (item: ShoppingListItemDto) =>
    item.isChecked ? null : (item.checkedAmount ?? null);

  const renderRow = (item: ShoppingListItemDto & { isLocal: boolean }) => (
    <li key={`${item.productId}-${item.unit}`}>
      <Row
        className={cn(
          'flex min-h-[52px] items-center gap-3 px-4',
          canTick && 'hover:bg-accent/40 cursor-pointer',
        )}
        data-testid="shopping-list-row"
      >
        {canTick && (
          <Checkbox
            className="size-[22px]"
            checked={item.isChecked}
            onChange={(e) => {
              toggle(item, e.target.checked);
            }}
          />
        )}
        <span
          className={`min-w-0 flex-1 font-medium ${item.isChecked ? 'text-muted-foreground' : ''}`}
        >
          <span className={item.isChecked ? 'line-through' : ''}>{item.productName}</span>
          {partlyBought(item) !== null ? (
            <span className="text-muted-foreground block text-xs font-normal">
              {t('shopping_list.more_needed', {
                // Amounts have two decimals; fewer here could read "0 kg more".
                more: quantity(Number(item.totalAmount) - Number(item.checkedAmount), item.unit, 2),
                bought: quantity(Number(item.checkedAmount), item.unit, 2),
              })}
            </span>
          ) : null}
          {item.isLocal ? (
            <span className="text-muted-foreground block text-xs font-normal">
              {t(online ? 'shopping_list.saved_locally' : 'shopping_list.waiting_to_sync')}
            </span>
          ) : null}
        </span>
        <span className="text-muted-foreground tnum">
          {quantity(Number(item.totalAmount), item.unit)}
        </span>
      </Row>
    </li>
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('shopping_list.title')}
        subtitle={
          household
            ? t('shopping_list.subtitle_shared', {
                household: household.name,
                range: dayRange(appliedRange.from, appliedRange.to),
              })
            : t('shopping_list.subtitle', { range: dayRange(appliedRange.from, appliedRange.to) })
        }
        actions={
          <>
            <Popover open={rangeOpen} onOpenChange={setRangeOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="xl" data-testid="shopping-list-range">
                  <CalendarDays className="size-4" />
                  {dayRange(appliedRange.from, appliedRange.to)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 space-y-3">
                <div
                  role="group"
                  aria-label={t('shopping_list.quick_ranges')}
                  className="grid gap-2"
                >
                  {(['thisWeek', 'nextWeek', 'next7Days'] as const).map((key) => (
                    <Button
                      key={key}
                      variant="outline"
                      size="sm"
                      aria-pressed={
                        ranges[key].from === appliedRange.from && ranges[key].to === appliedRange.to
                      }
                      onClick={() => {
                        applyRange(ranges[key]);
                      }}
                    >
                      {t(`shopping_list.range.${key}`)}
                    </Button>
                  ))}
                </div>
                <div>
                  <Label id="shopping-list-from-label">{t('shopping_list.from')}</Label>
                  <DatePicker
                    testId="shopping-list-from"
                    labelledBy="shopping-list-from-label"
                    value={draftFrom}
                    onChange={(v) => {
                      setDraftFrom(v ?? '');
                    }}
                  />
                </div>
                <div>
                  <Label id="shopping-list-to-label">{t('shopping_list.to')}</Label>
                  <DatePicker
                    testId="shopping-list-to"
                    labelledBy="shopping-list-to-label"
                    value={draftTo}
                    onChange={(v) => {
                      setDraftTo(v ?? '');
                    }}
                  />
                </div>
                {draftFrom && draftTo && draftFrom > draftTo ? (
                  <p role="alert" className="text-destructive text-sm">
                    {t('shopping_list.date_range_error')}
                  </p>
                ) : null}
                <Button className="w-full" onClick={handleApply} disabled={rangeInvalid}>
                  {t('shopping_list.apply')}
                </Button>
              </PopoverContent>
            </Popover>
            <Button
              variant="outline"
              size="xl"
              disabled={todo.length === 0}
              onClick={() => {
                void handleCopy();
              }}
              data-testid="shopping-list-copy"
            >
              <Clipboard className="size-4" />
              {t('shopping_list.copy')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="xl"
                  aria-label={t('shopping_list.more')}
                  data-testid="shopping-list-more"
                >
                  <Ellipsis className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={todo.length === 0}
                  onSelect={handleExportCsv}
                  data-testid="shopping-list-export-csv"
                >
                  <Download />
                  {t('shopping_list.export_csv')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={items.length === 0}
                  onSelect={handleExportJson}
                  data-testid="shopping-list-export-json"
                >
                  <FileJson />
                  {t('shopping_list.export_json')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {loadFailed(listQuery) ? (
        <LoadError queries={[listQuery]} title={t('shopping_list.title')} />
      ) : listQuery.isPending ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-[52px]" />
          <Skeleton className="h-[52px]" />
          <Skeleton className="h-[52px]" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title={t('shopping_list.empty_title')}
          description={t('shopping_list.empty_desc')}
        />
      ) : (
        <>
          <div className="mb-4" data-testid="shopping-list-progress">
            <p className="text-muted-foreground mb-1.5 text-sm">
              {t('shopping_list.progress', { done: bought.length, total: items.length })}
            </p>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={items.length}
              aria-valuenow={bought.length}
              aria-label={t('shopping_list.progress', { done: bought.length, total: items.length })}
              className="bg-track h-1.5 overflow-hidden rounded-full"
            >
              <div
                className="bg-primary h-full"
                style={{ width: `${String((bought.length / items.length) * 100)}%` }}
              />
            </div>
          </div>
          {todo.length > 0 ? (
            <ul className="bg-card divide-border divide-y overflow-hidden rounded-lg border">
              {todo.map(renderRow)}
            </ul>
          ) : null}
          {bought.length > 0 ? (
            <section
              className="mt-6"
              aria-label={t('shopping_list.bought', { count: bought.length })}
            >
              <div className="mb-1 flex items-center justify-between px-4">
                <h2 className="text-muted-foreground text-sm font-semibold">
                  {t('shopping_list.bought', { count: bought.length })}
                </h2>
                {canTick && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={uncheckAll}
                    data-testid="shopping-list-uncheck-all"
                  >
                    {t('shopping_list.uncheck_all')}
                  </Button>
                )}
              </div>
              <ul className="bg-card divide-border divide-y overflow-hidden rounded-lg border">
                {bought.map(renderRow)}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </PageContainer>
  );
}
