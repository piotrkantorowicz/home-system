import { httpError } from '@shared/api/httpError';
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api } from '../client';
import { queryKeys } from '../queryKeys';
import { refreshAfterSave } from '../refreshAfterSave';

import type { components } from '../generated/schema';

export interface DailyNutrition {
  date: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export type MealEntryDto = components['schemas']['MealEntryDto'];
type MealEntry = MealEntryDto;
type CreateMealEntryRequest = components['schemas']['CreateMealEntryRequest'];
type UpdateMealEntryRequest = components['schemas']['UpdateMealEntryRequest'];
export type OverrideMealEntryRequest = components['schemas']['OverrideMealEntryRequest'];
export type BulkCompleteMealsResponse = components['schemas']['BulkCompleteMealsResponse'];

interface MealsQueryParams {
  from?: string;
  to?: string;
  /** Household member whose meals to read; absent = the caller. */
  personId?: string;
}

export function mealsOptions(params: MealsQueryParams = {}) {
  const { from, to, personId } = params;

  return queryOptions({
    queryKey: queryKeys.meals.list({
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(personId !== undefined ? { personId } : {}),
    }),
    queryFn: async (): Promise<MealEntry[]> => {
      const response = await api.GET('/api/v1/meals', {
        params: {
          query: {
            ...(from !== undefined ? { From: from } : {}),
            ...(to !== undefined ? { To: to } : {}),
            ...(personId !== undefined ? { personId } : {}),
          },
        },
      });

      if (!response.data) throw httpError('Failed to fetch meals', response.response);
      return response.data;
    },
  });
}

/**
 * The server names another person's private recipes and products in English only; show them in the
 * app's language.
 */
function nameHidden(meals: MealEntry[], recipeName: string, productName: string): MealEntry[] {
  return meals.map((meal) => ({
    ...meal,
    recipeName: meal.recipeHidden ? recipeName : meal.recipeName,
    actualRecipe: meal.actualRecipe?.hidden
      ? { ...meal.actualRecipe, name: recipeName }
      : meal.actualRecipe,
    actualProducts: meal.actualProducts.map((p) => (p.hidden ? { ...p, productName } : p)),
  }));
}

export function useMeals(params: MealsQueryParams = {}) {
  const { t } = useTranslation();
  return useQuery({
    ...mealsOptions(params),
    select: (meals) =>
      nameHidden(meals, t('calendar.private_recipe'), t('calendar.private_product')),
    // Keep the previous range on screen while paging, but never another person's meals:
    // the page's action controls already follow the newly selected person.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1].personId === params.personId ? previous : undefined,
  });
}

export function useCreateMeal() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: CreateMealEntryRequest): Promise<MealEntry> => {
      const response = await api.POST('/api/v1/meals', { body: data });
      if (!response.response.ok) throw httpError('Failed to create meal entry', response.response);
      return response.data as unknown as MealEntry;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meals.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.nutritionSummary.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.shoppingList.all() });
    },
    // It can be saved although its answer was lost. The message about the failure does not wait.
    onError: () => {
      void refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]);
    },
  });
}

export interface CopyMealsResult {
  copied: number;
  /** The ones the server did not take, to try again. */
  failed: CreateMealEntryRequest[];
  /** Why the first of them failed. */
  error: unknown;
}

/**
 * Plans several meals. One that fails does not stop the others, so the result tells both.
 * `mutationKey` lets a screen that was left and opened again see that its copy is still running.
 */
export function useCopyMeals(mutationKey?: readonly string[]) {
  const queryClient = useQueryClient();

  return useMutation({
    ...(mutationKey === undefined ? {} : { mutationKey }),
    networkMode: 'always',
    mutationFn: async (requests: CreateMealEntryRequest[]): Promise<CopyMealsResult> => {
      const failed: CreateMealEntryRequest[] = [];
      let error: unknown;
      // One at a time: a whole week at once could be dozens of requests.
      for (const body of requests) {
        try {
          const { response } = await api.POST('/api/v1/meals', { body });
          if (!response.ok) throw httpError('Failed to copy meal entry', response);
        } catch (reason) {
          if (failed.length === 0) error = reason;
          failed.push(body);
        }
      }
      return { copied: requests.length - failed.length, failed, error };
    },
    onSuccess: async ({ copied }) => {
      const refreshed = refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]);
      // A meal can be saved although its answer was lost, so the plan is read again even when all
      // failed. The message about that does not wait for it.
      if (copied > 0) await refreshed;
    },
  });
}

export function useUpdateMeal() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: UpdateMealEntryRequest;
    }): Promise<MealEntry> => {
      const response = await api.PUT('/api/v1/meals/{id}', {
        params: { path: { id } },
        body: data,
      });
      if (!response.response.ok) throw httpError('Failed to update meal entry', response.response);
      return response.data as unknown as MealEntry;
    },
    // Pending until the plan is read again: a moved meal has left its old place before the dialog
    // closes, so the focus does not go back to something that is about to disappear.
    onSuccess: () =>
      refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]),
  });
}

export function useCompleteMeal() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string): Promise<void> => {
      const response = await api.PATCH('/api/v1/meals/{id}/complete', {
        params: { path: { id } },
      });
      if (!response.response.ok) throw httpError('Failed to complete meal', response.response);
    },
    onSuccess: async () => {
      await refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]);
    },
  });
}

/** A recipe or product that a refused save names, because it is deleted or no longer visible to the caller. */
export interface UnavailableItem {
  kind: 'recipe' | 'product';
  id: string;
  /** The recorded recipe is private to somebody else by now, or may be, so its name must not be shown. */
  hidden?: boolean;
}

const UNAVAILABLE_KINDS: Record<string, UnavailableItem['kind']> = {
  'diet_planner.recipe_unavailable': 'recipe',
  'diet_planner.product_unavailable': 'product',
};

function unavailableItem(problem: unknown): UnavailableItem | undefined {
  const { code, resourceId } = (problem ?? {}) as { code?: unknown; resourceId?: unknown };
  const kind = typeof code === 'string' ? UNAVAILABLE_KINDS[code] : undefined;
  return kind && typeof resourceId === 'string' ? { kind, id: resourceId } : undefined;
}

export function useOverrideMeal() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: OverrideMealEntryRequest;
    }): Promise<void> => {
      const response = await api.PATCH('/api/v1/meals/{id}/override', {
        params: { path: { id } },
        body: data,
      });
      if (!response.response.ok) {
        const unavailable = unavailableItem(response.error);
        if (unavailable?.kind === 'recipe') {
          // Deleted since the meals were loaded, and perhaps made private before: only the entry as it is now tells.
          try {
            await queryClient.invalidateQueries(
              { queryKey: queryKeys.meals.all() },
              { throwOnError: true },
            );
            unavailable.hidden = queryClient
              .getQueriesData<MealEntry[]>({ queryKey: queryKeys.meals.all() })
              .flatMap(([, meals]) => meals ?? [])
              .some(
                ({ actualRecipe }) => actualRecipe?.id === unavailable.id && actualRecipe.hidden,
              );
          } catch {
            // Not known, so the name stays out.
            unavailable.hidden = true;
          }
        }
        throw Object.assign(httpError('Failed to override meal', response.response), {
          unavailable,
        });
      }
    },
    // Awaited: the dialog opens from the cached entry, which must be the saved one.
    onSuccess: async () => {
      await refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]);
    },
  });
}

type RecordSnackRequest = components['schemas']['RecordSnackRequest'];
type UpdateSnackRequest = components['schemas']['UpdateSnackRequest'];

function refreshAfterSnack(queryClient: QueryClient) {
  // The shopping list is not affected: nothing is bought for what is already eaten.
  return refreshAfterSave(queryClient, [queryKeys.meals.all(), queryKeys.nutritionSummary.all()]);
}

/** Records products eaten without a planned meal; they count as eaten at once. */
export function useRecordSnack() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: RecordSnackRequest): Promise<void> => {
      const { response, error } = await api.POST('/api/v1/meals/snacks', { body: data });
      if (!response.ok)
        throw Object.assign(httpError('Failed to record snack', response), {
          unavailable: unavailableItem(error),
        });
    },
    onSuccess: () => refreshAfterSnack(queryClient),
    // As for a meal: it can be saved although its answer was lost.
    onError: () => {
      void refreshAfterSnack(queryClient);
    },
  });
}

export function useUpdateSnack() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ id, data }: { id: string; data: UpdateSnackRequest }): Promise<void> => {
      const { response, error } = await api.PUT('/api/v1/meals/snacks/{id}', {
        params: { path: { id } },
        body: data,
      });
      if (!response.ok)
        throw Object.assign(httpError('Failed to update snack', response), {
          unavailable: unavailableItem(error),
        });
    },
    onSuccess: () => refreshAfterSnack(queryClient),
  });
}

export function useResetMeal() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string): Promise<void> => {
      const response = await api.PATCH('/api/v1/meals/{id}/reset', {
        params: { path: { id } },
      });
      if (!response.response.ok) throw httpError('Failed to reset meal', response.response);
    },
    onSuccess: async () => {
      await refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]);
    },
  });
}

export function useBulkCompleteMeals() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async ({
      date,
      personId,
    }: {
      date: string;
      personId?: string | undefined;
    }): Promise<BulkCompleteMealsResponse> => {
      const response = await api.POST('/api/v1/meals/bulk-complete', {
        body: { date, personId: personId ?? null },
      });
      if (!response.response.ok || !response.data)
        throw httpError('Failed to bulk complete meals', response.response);
      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meals.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.nutritionSummary.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.shoppingList.all() });
    },
  });
}

export function useDeleteMeal() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string): Promise<void> => {
      const response = await api.DELETE('/api/v1/meals/{id}', {
        params: { path: { id } },
      });
      if (!response.response.ok) throw httpError('Failed to delete meal entry', response.response);
    },
    // Pending until the plan is read again: the meal is gone before the dialog closes, so the focus
    // does not go back to something that is about to disappear.
    onSuccess: () =>
      refreshAfterSave(queryClient, [
        queryKeys.meals.all(),
        queryKeys.nutritionSummary.all(),
        queryKeys.shoppingList.all(),
      ]),
  });
}

/** The API types let a number be written as a string too; the app counts with numbers. */
function toDailyNutrition(day: components['schemas']['DailyNutritionDto']): DailyNutrition {
  return {
    date: day.date,
    calories: Number(day.calories),
    protein: Number(day.protein),
    carbs: Number(day.carbs),
    fat: Number(day.fat),
    fiber: Number(day.fiber),
  };
}

export function nutritionSummaryOptions(params: { from: string; to: string }) {
  return queryOptions({
    queryKey: queryKeys.nutritionSummary.detail(params),
    queryFn: async (): Promise<DailyNutrition[]> => {
      const response = await api.GET('/api/v1/meals/nutrition-summary', {
        params: { query: { From: params.from, To: params.to } },
      });
      if (!response.response.ok)
        throw httpError('Failed to fetch nutrition summary', response.response);
      return (response.data ?? []).map(toDailyNutrition);
    },
  });
}

export function useNutritionSummary(params: { from: string; to: string }) {
  return useQuery(nutritionSummaryOptions(params));
}

export function useValidateImport() {
  return useMutation({
    networkMode: 'always',
    mutationFn: async (importData: components['schemas']['ImportDto']) => {
      const response = await api.POST('/api/v1/meals/validate', {
        body: importData,
      });

      if (!response.response.ok) {
        throw httpError('Validation API call failed', response.response);
      }

      if (!response.data) {
        throw new Error('Validation returned no data');
      }

      return response.data;
    },
  });
}

export function useExecuteImport() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (importData: components['schemas']['ImportDto']) => {
      const response = await api.POST('/api/v1/meals/import', {
        body: importData,
      });

      if (!response.response.ok) throw httpError('Import failed', response.response);
      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meals.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.nutritionSummary.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.shoppingList.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
    },
  });
}
