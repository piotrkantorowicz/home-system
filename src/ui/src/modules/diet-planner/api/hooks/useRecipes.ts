import { httpError } from '@shared/api/httpError';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../client';
import { errorBody } from '../errorBody';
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
    networkMode: 'always',
    mutationFn: async (recipeData: components['schemas']['CreateRecipeRequest']) => {
      const response = await api.POST('/api/v1/recipes', {
        body: recipeData,
      });

      if (!response.response.ok || !response.data) {
        const detail = (response.error as { detail?: string } | undefined)?.detail ?? '';
        throw Object.assign(
          httpError(`Failed to create recipe${detail ? `: ${detail}` : ''}`, response.response),
          { cause: response.error },
        );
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
    networkMode: 'always',
    mutationFn: async (recipeData: components['schemas']['UpdateRecipeRequest']) => {
      const response = await api.PUT('/api/v1/recipes/{id}', {
        params: {
          path: { id },
        },
        body: recipeData,
      });

      if (!response.response.ok) {
        throw Object.assign(httpError('Failed to update recipe', response.response), {
          cause: response.error,
        });
      }

      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.detail(id) });
    },
  });
}

/** Makes the caller's own private recipe visible to their household and changes nothing else. */
export function useShareRecipe(id: string) {
  const queryClient = useQueryClient();
  const update = useUpdateRecipe(id);

  return useMutation({
    networkMode: 'always',
    mutationFn: async () => {
      // The read below would join a load that already waits for the connection, and wait with it.
      await queryClient.cancelQueries({ queryKey: queryKeys.recipes.detail(id), exact: true });
      // The update replaces the whole recipe, so it must not send back a cached, older one.
      const recipe = await queryClient.query({
        ...recipeOptions(id),
        staleTime: 0,
        // Without a connection it fails at once; waiting for one, the recipe would be shared later.
        networkMode: 'always',
        retry: false,
      });
      // The query turns a 404 into null.
      if (!recipe) throw httpError('Recipe not found', { status: 404 });
      // Shared elsewhere in the meantime, maybe with everyone: do not narrow that.
      if (recipe.visibility !== 'Private') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
        return;
      }
      await update.mutateAsync({
        name: recipe.name,
        description: recipe.description,
        instructions: recipe.instructions,
        servings: recipe.servings,
        prepTimeMinutes: recipe.prepTimeMinutes,
        visibility: 'Household',
        ingredients: recipe.ingredients.map(({ productId, amount, unit }) => ({
          productId,
          amount,
          unit,
        })),
      });
    },
  });
}

export function useDeleteRecipe() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ id }: { id: string }) => {
      const response = await api.DELETE('/api/v1/recipes/{id}', {
        params: {
          path: { id },
        },
      });

      // The problem body says where the item is still used.
      // Without a body there is no `error`, only the status.
      if (!response.response.ok) {
        throw errorBody(response.error, 'Failed to delete recipe', response.response);
      }

      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
    },
  });
}
