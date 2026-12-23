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
        if (!v) return { ...i, isChecked: false };
        return i.productId === v.productId && i.unit === v.unit
          ? { ...i, isChecked: v.isChecked }
          : i;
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
        body: { from: params.from, to: params.to, ...v },
      });
      if (!response.ok) throw new Error('Failed to save shopping check');
    },
    onMutate: async (v) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ShoppingListItemDto[]>(key);
      queryClient.setQueryData<ShoppingListItemDto[]>(key, (items) =>
        items?.map((i) =>
          i.productId === v.productId && i.unit === v.unit ? { ...i, isChecked: v.isChecked } : i,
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
        items?.map((i) => ({ ...i, isChecked: false })),
      );
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      queryClient.setQueryData(key, ctx?.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
