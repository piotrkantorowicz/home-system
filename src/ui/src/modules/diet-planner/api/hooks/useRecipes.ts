import { httpError } from '@shared/api/httpError';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

export type RecipeDto = components['schemas']['RecipeDto'];

interface RecipesQueryParams {
  search?: string;
  onlyMine?: boolean;
  onlyHighProtein?: boolean;
  onlyQuick?: boolean;
  page?: number;
  pageSize?: number;
}

export function recipeListOptions(params: RecipesQueryParams = {}) {
  const {
    search = '',
    onlyMine = false,
    onlyHighProtein = false,
    onlyQuick = false,
    page = 1,
    pageSize = 50,
  } = params;

  return queryOptions({
    queryKey: queryKeys.recipes.list({
      search,
      onlyMine,
      onlyHighProtein,
      onlyQuick,
      page,
      pageSize,
    }),
    queryFn: async () => {
      const response = await api.GET('/api/v1/recipes', {
        params: {
          query: {
            Search: search,
            OnlyMine: onlyMine,
            OnlyHighProtein: onlyHighProtein,
            OnlyQuick: onlyQuick,
            Page: page,
            PageSize: pageSize,
          },
        },
      });

      if (!response.data) {
        throw httpError('Failed to fetch recipes', response.response);
      }

      return response.data;
    },
  });
}

export function useRecipes(params: RecipesQueryParams = {}) {
  return useQuery({ ...recipeListOptions(params), placeholderData: keepPreviousData });
}

export function recipeOptions(id: string) {
  return queryOptions({
    // Suspense: offline it has to wait for the connection. An error would replace the whole page.
    networkMode: 'online',
    queryKey: queryKeys.recipes.detail(id),
    queryFn: async (): Promise<RecipeDto | null> => {
      const response = await api.GET('/api/v1/recipes/{id}', {
        params: {
          path: { id },
        },
      });

      // A missing recipe is a valid, expected state — pages render "not found" for null.
      if (response.response.status === 404) {
        return null;
      }

      if (!response.data) {
        throw httpError('Failed to fetch recipe', response.response);
      }

      return response.data;
    },
  });
}

export function useRecipe(id: string) {
  return useQuery({ ...recipeOptions(id), enabled: !!id });
}

export function useCreateRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (recipeData: components['schemas']['CreateRecipeRequest']) => {
      const response = await api.POST('/api/v1/recipes', {
        body: recipeData,
      });

      if (!response.response.ok || !response.data) {
        const detail = (response.error as { detail?: string } | undefined)?.detail ?? '';
        throw new Error(`Failed to create recipe${detail ? `: ${detail}` : ''}`, {
          cause: response.error,
        });
      }

      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
    },
  });
}

export function useUpdateRecipe(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (recipeData: components['schemas']['UpdateRecipeRequest']) => {
      const response = await api.PUT('/api/v1/recipes/{id}', {
        params: {
          path: { id },
        },
        body: recipeData,
      });

      if (!response.response.ok) {
        throw new Error('Failed to update recipe', { cause: response.error });
      }

      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.detail(id) });
    },
  });
}

export function useDeleteRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id }: { id: string }) => {
      const response = await api.DELETE('/api/v1/recipes/{id}', {
        params: {
          path: { id },
        },
      });

      // The problem body says where the item is still used.
      // Without a body there is no `error`, only the status.
      if (!response.response.ok) {
        // REASON: openapi-fetch resolves on HTTP errors; the body is what the pages render.
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw response.error ?? new Error('Failed to delete recipe');
      }

      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
    },
  });
}
