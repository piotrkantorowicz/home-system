import { httpError } from '@shared/api/httpError';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';
import { refreshAfterSave } from '../refreshAfterSave';

import type { components } from '../generated/schema';

export interface Goal {
  id: string;
  dailyCalorieTarget: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
  fiberGrams: number | null;
  /** First day of the plan, `YYYY-MM-DD`. */
  planStartDate?: string | null;
  createdAt: string;
  updatedAt: string | null;
}

/** `planStartDate` omitted or `null`: today on create, unchanged on update. */
export interface GoalData {
  dailyCalorieTarget: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
  fiberGrams: number | null;
  planStartDate?: string | null;
}

/** The API types let a number be written as a string too; the app counts with numbers. */
function toGoal(goal: components['schemas']['GoalDto']): Goal {
  const toNumber = (value: number | string | null) =>
    typeof value === 'string' ? Number(value) : value;
  return {
    ...goal,
    dailyCalorieTarget: toNumber(goal.dailyCalorieTarget),
    proteinGrams: toNumber(goal.proteinGrams),
    carbsGrams: toNumber(goal.carbsGrams),
    fatGrams: toNumber(goal.fatGrams),
    fiberGrams: toNumber(goal.fiberGrams),
  };
}

export function goalsOptions() {
  return queryOptions({
    queryKey: queryKeys.goals.detail(),
    queryFn: async (): Promise<Goal | null> => {
      const response = await api.GET('/api/v1/goals');

      // An error answer may have no body, and then no `error`: it must not pass for "no goals".
      if (!response.response.ok) throw httpError('Failed to fetch goals', response.response);

      // Server returns null body when no goals have been set yet — that is a valid success state
      return response.data ? toGoal(response.data) : null;
    },
  });
}

export function useGoals() {
  return useQuery(goalsOptions());
}

export function useCreateGoals() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: GoalData) => {
      const response = await api.POST('/api/v1/goals', { body: data });

      if (!response.response.ok) {
        throw httpError('Failed to create goals', response.response);
      }
    },
    onSuccess: async () => {
      await refreshAfterSave(queryClient, [queryKeys.goals.detail()]);
    },
  });
}

export function useUpdateGoals() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: GoalData) => {
      const response = await api.PUT('/api/v1/goals', { body: data });

      if (!response.response.ok) {
        throw httpError('Failed to update goals', response.response);
      }
    },
    onSuccess: async () => {
      await refreshAfterSave(queryClient, [queryKeys.goals.detail()]);
    },
  });
}
