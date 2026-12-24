import { httpError } from '@shared/api/httpError';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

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

const checksKey = (params: ShoppingListParams) =>
  ['shopping-checks', params.from, params.to] as const;

interface CheckVariables {
  productId: string;
  unit: string;
  isChecked: boolean;
  /** What the row showed when it was ticked; the tick covers no more than this. */
  amount?: number | undefined;
}

/** A row as the server will report it after this tick, so optimistic and unsaved ticks agree with it. */
export function applyCheck(
  item: ShoppingListItemDto,
  check: Pick<CheckVariables, 'isChecked' | 'amount'> | undefined,
): ShoppingListItemDto {
  if (!check?.isChecked) return { ...item, isChecked: false, checkedAmount: null };
  if (check.amount === undefined) return { ...item, isChecked: true, checkedAmount: null };
  const bought = Math.max(check.amount, Number(item.checkedAmount ?? 0));
  return { ...item, isChecked: Number(item.totalAmount) <= bought, checkedAmount: bought };
}

export function useShoppingList(params: ShoppingListParams) {
  const query = useQuery({
    ...shoppingListOptions(params),
    placeholderData: keepPreviousData,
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

/** Ticks or unticks one row for the whole household; the row flips at once and rolls back if the API refuses. */
export function useSetShoppingCheck(params: ShoppingListParams) {
  const queryClient = useQueryClient();
  const key = queryKeys.shoppingList.detail(params);
  return useMutation({
    mutationKey: checksKey(params),
    mutationFn: async (v: CheckVariables) => {
      const { response } = await api.PUT('/api/v1/meals/shopping-list/checks', {
        body: { from: params.from, to: params.to, ...v, amount: v.amount ?? null },
      });
      if (!response.ok) throw new Error('Failed to save shopping check');
    },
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
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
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
      if (!response.ok) throw new Error('Failed to clear shopping checks');
    },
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
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
