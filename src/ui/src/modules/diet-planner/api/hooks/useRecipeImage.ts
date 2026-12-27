import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { RecipeDto } from './useRecipes';

export class RecipeImageError extends Error {
  readonly status: number;

  constructor(status: number) {
    super('Recipe image request failed');
    this.status = status;
  }
}

const IMAGE_PATHS = {
  detail: '/api/v1/recipes/{id}/image',
  thumbnail: '/api/v1/recipes/{id}/image/thumbnail',
} as const;

export function recipeImageOptions(
  id: string,
  version: string,
  scope: string,
  variant: keyof typeof IMAGE_PATHS = 'detail',
) {
  return queryOptions({
    queryKey: queryKeys.recipeImages[variant](scope, id, version),
    queryFn: async ({ signal }) => {
      const response = await api.GET(IMAGE_PATHS[variant], {
        params: { path: { id } },
        parseAs: 'blob',
        cache: 'no-store',
        signal,
      });
      if ([401, 403, 404].includes(response.response.status)) return null;
      if (!response.response.ok || !response.data) {
        throw new RecipeImageError(response.response.status);
      }
      return response.data;
    },
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
}

/** Whether this installation stores photos. The answer changes only with a restart of the API. */
export function recipeImageSettingsOptions() {
  return queryOptions({
    queryKey: queryKeys.recipeImageSettings(),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/v1/recipes/image-settings');
      if (!data) throw new RecipeImageError(response.status);
      return data;
    },
    staleTime: Infinity,
  });
}

interface RecipeImageChange {
  id: string;
  /** `null` removes the photo. */
  file: File | null;
}

export function useChangeRecipeImage(scope: string | null) {
  const client = useQueryClient();
  const mountedScope = useRef<string | null>(null);
  useEffect(() => {
    mountedScope.current = scope;
    return () => {
      mountedScope.current = null;
    };
  }, [scope]);
  return useMutation({
    networkMode: 'always',
    // The scope may change while the request runs: remember the one it started in.
    onMutate: () => scope,
    mutationFn: async ({ id, file }: RecipeImageChange) => {
      if (!file) {
        const response = await api.DELETE('/api/v1/recipes/{id}/image', {
          params: { path: { id } },
        });
        if (!response.response.ok) throw new RecipeImageError(response.response.status);
        return null;
      }
      const form = new FormData();
      form.append('file', file);
      const response = await api.PUT('/api/v1/recipes/{id}/image', {
        params: { path: { id } },
        // OpenAPI represents binary files as strings; serialize the actual File as multipart.
        body: { file: file.name },
        bodySerializer: () => form,
      });
      if (!response.response.ok || !response.data) {
        throw new RecipeImageError(response.response.status);
      }
      return response.data;
    },
    onSuccess: async (image, { id }, startedIn) => {
      const queryKey = queryKeys.recipeImages.all(startedIn ?? '', id);
      await client.cancelQueries({ queryKey });
      client.removeQueries({ queryKey });
      // Only the mounted scope may write response data into the unscoped recipe cache.
      if (startedIn && mountedScope.current === startedIn) {
        client.setQueryData<RecipeDto | null>(queryKeys.recipes.detail(id), (recipe) =>
          recipe ? { ...recipe, image } : recipe,
        );
      }
      // Navigation must not suppress invalidation; refetches use the current credentials.
      void client.invalidateQueries({ queryKey: queryKeys.recipes.all() });
    },
    onError: async (error, { id }, startedIn) => {
      if (error instanceof RecipeImageError && [401, 403, 404, 409].includes(error.status)) {
        const queryKey = queryKeys.recipeImages.all(startedIn ?? '', id);
        await client.cancelQueries({ queryKey });
        client.removeQueries({ queryKey });
        void client.invalidateQueries({ queryKey: queryKeys.recipes.detail(id) });
      }
    },
  });
}
