import { httpError } from '@shared/api/httpError';
import {
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';
import type { QueryClient, QueryKey } from '@tanstack/react-query';

export type ShoppingListItemDto = components['schemas']['ShoppingListItemDto'];

interface ShoppingListParams {
  from: string;
  to: string;
}

export function shoppingListOptions(params: ShoppingListParams) {
  return queryOptions({
    queryKey: queryKeys.shoppingList.detail(params),
    queryFn: async (): Promise<ShoppingListItemDto[]> => {
      const response = await api.GET('/api/v1/meals/shopping-list', {
        params: { query: { From: params.from, To: params.to } },
      });
      if (!response.data) throw httpError('Failed to fetch shopping list', response.response);
      return response.data;
    },
  });
}

/** How often the open list picks up what other members ticked. */
const POLL_MS = 10_000;

/**
 * A saved change waits for the fresh list. A failed one does not: offline the list is retried for
 * seconds, and until the caller hears of the failure the tick is nowhere a reload would find it.
 */
function refreshAfter(queryClient: QueryClient, queryKey: QueryKey, error: Error | null) {
  const refreshed = queryClient.invalidateQueries({ queryKey });
  return error ? undefined : refreshed;
}

const checksKey = (params: ShoppingListParams) =>
  ['shopping-checks', params.from, params.to] as const;

interface CheckVariables {
  productId: string;
  unit: string;
  isChecked: boolean;
  /** What the row showed when it was ticked; the tick covers no more than this. */
  amount?: number | undefined;
  /** What the row's meals had already used up by then; a tick sent later still covers the right ones. */
  eatenAmount?: number | undefined;
}

/** A row as the server will report it after this tick, so optimistic and unsaved ticks agree with it. */
export function applyCheck(
  item: ShoppingListItemDto,
  check: Pick<CheckVariables, 'isChecked' | 'amount' | 'eatenAmount'> | undefined,
): ShoppingListItemDto {
  if (!check?.isChecked) return { ...item, isChecked: false, checkedAmount: null };
  if (check.amount === undefined) return { ...item, isChecked: true, checkedAmount: null };
  const eatenNow = Number(item.eatenAmount ?? 0);
  // Meals eaten since the tick used up their part of it. Two decimals, as the API has.
  const left = Math.round((check.amount + (check.eatenAmount ?? eatenNow) - eatenNow) * 100) / 100;
  const bought = Math.max(left, Number(item.checkedAmount ?? 0));
  if (bought <= 0) return { ...item, isChecked: false, checkedAmount: null };
  return { ...item, isChecked: Number(item.totalAmount) <= bought, checkedAmount: bought };
}

/** The server sorts names by Polish rules, whatever the language of the app. */
const byName = new Intl.Collator('pl');

/**
 * The server names a hidden product in English only, and sorts by that name; show it in the app's
 * language, where that name belongs. Rows with the same name keep the server's order.
 */
function nameHidden(items: ShoppingListItemDto[], productName: string): ShoppingListItemDto[] {
  if (!items.some((item) => item.hidden)) return items;
  return items
    .map((item) => (item.hidden ? { ...item, productName } : item))
    .toSorted((a, b) => byName.compare(a.productName, b.productName));
}

export function useShoppingList(params: ShoppingListParams) {
  const { t } = useTranslation();
  const query = useQuery({
    ...shoppingListOptions(params),
    select: (items) => nameHidden(items, t('calendar.private_product')),
    refetchInterval: POLL_MS,
  });
  // A refetch that started before the server saved a tick must not undo it on screen, so
  // unsaved ticks are laid over whatever was fetched. No variables means "untick all".
  const pending = useMutationState({
    filters: { mutationKey: checksKey(params), status: 'pending' },
    select: (mutation) => mutation.state.variables as CheckVariables | undefined,
  });
  const data = pending.reduce(
    (items, v) =>
      items?.map((i) => {
        if (!v) return applyCheck(i, undefined);
        return i.productId === v.productId && i.unit === v.unit ? applyCheck(i, v) : i;
      }),
    query.data,
  );
  return { ...query, data };
}

export async function putShoppingCheck(params: ShoppingListParams, v: CheckVariables) {
  const { response } = await api.PUT('/api/v1/meals/shopping-list/checks', {
    body: {
      from: params.from,
      to: params.to,
      ...v,
      amount: v.amount ?? null,
      eatenAmount: v.eatenAmount ?? null,
    },
  });
  if (!response.ok) throw httpError('Failed to save shopping check', response);
}

/** Ticks or unticks one row for the whole household; the row flips at once and rolls back if the API refuses. */
export function useSetShoppingCheck(params: ShoppingListParams) {
  const queryClient = useQueryClient();
  const key = queryKeys.shoppingList.detail(params);
  return useMutation({
    mutationKey: checksKey(params),
    mutationFn: (v: CheckVariables) => putShoppingCheck(params, v),
    // Offline it fails at once, so the page can keep the tick on the device; paused, a reload loses it.
    networkMode: 'always',
    onMutate: async (v) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ShoppingListItemDto[]>(key);
      queryClient.setQueryData<ShoppingListItemDto[]>(key, (items) =>
        items?.map((i) =>
          i.productId === v.productId && i.unit === v.unit ? applyCheck(i, v) : i,
        ),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      queryClient.setQueryData(key, ctx?.previous);
    },
    onSettled: (_data, error) => refreshAfter(queryClient, key, error),
  });
}

export function useClearShoppingChecks(params: ShoppingListParams) {
  const queryClient = useQueryClient();
  const key = queryKeys.shoppingList.detail(params);
  return useMutation({
    mutationKey: checksKey(params),
    mutationFn: async () => {
      const { response } = await api.DELETE('/api/v1/meals/shopping-list/checks', {
        params: { query: { From: params.from, To: params.to } },
      });
      if (!response.ok) throw httpError('Failed to clear shopping checks', response);
    },
    networkMode: 'always',
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ShoppingListItemDto[]>(key);
      queryClient.setQueryData<ShoppingListItemDto[]>(key, (items) =>
        items?.map((i) => applyCheck(i, undefined)),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      queryClient.setQueryData(key, ctx?.previous);
    },
    onSettled: (_data, error) => refreshAfter(queryClient, key, error),
  });
}
