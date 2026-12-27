import { httpError } from '@shared/api/httpError';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

export type MealSlotDto = components['schemas']['MealSlotDto'];
export type MealScheduleConfigDto = components['schemas']['MealScheduleConfigDto'];
export type MealSlotRequest = components['schemas']['MealSlotRequest'];
export type UpdateMealScheduleRequest = components['schemas']['UpdateMealScheduleRequest'];

/** `personId` absent = the caller's schedule. */
export function mealScheduleOptions(personId?: string) {
  return queryOptions({
    queryKey: queryKeys.mealSchedule.detail(personId),
    queryFn: async (): Promise<MealScheduleConfigDto | null> => {
      const response = await api.GET('/api/v1/meal-schedule', {
        params: { query: personId !== undefined ? { personId } : {} },
      });

      // An error answer may have no body, and then no `error`: it must not pass for "no meal times".
      if (!response.response.ok) {
        throw httpError('Failed to fetch meal schedule', response.response);
      }

      return response.data ?? null;
    },
  });
}

export function useMealSchedule(personId?: string) {
  return useQuery(mealScheduleOptions(personId));
}

/** `personId` absent = the caller's schedule. */
export function useUpdateMealSchedule(personId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: UpdateMealScheduleRequest) => {
      const response = await api.PUT('/api/v1/meal-schedule', {
        params: { query: personId !== undefined ? { personId } : {} },
        body: data,
      });

      if (!response.response.ok) {
        // The problem body carries the `code` the form reads; an answer without a body has none.
        const problem: unknown = response.error;
        throw Object.assign(httpError('Failed to update meal schedule', response.response), {
          problem,
        });
      }

      return null;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.mealSchedule.all() });
    },
  });
}
