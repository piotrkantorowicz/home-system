import { httpError } from '@shared/api/httpError';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';
import { refreshAfterSave } from '../refreshAfterSave';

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

export interface GoalData {
  dailyCalorieTarget: number | null;
  proteinGrams: number | null;
  carbsGrams: number | null;
  fatGrams: number | null;
  fiberGrams: number | null;
  /** Omitted or `null`: today on create, unchanged on update. */
  planStartDate?: string | null;
}

interface GoalApiResponse {
  data?: Goal;
  response: Response;
}

export function goalsOptions() {
  return queryOptions({
    queryKey: queryKeys.goals.detail(),
    queryFn: async (): Promise<Goal | null> => {
      // REASON: /api/v1/goals is not yet in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).GET('/api/v1/goals')) as GoalApiResponse;

      // An error answer may have no body, and then no `error`: it must not pass for "no goals".
      if (!response.response.ok) throw httpError('Failed to fetch goals', response.response);

      // Server returns null body when no goals have been set yet — that is a valid success state
      return response.data ?? null;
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
      // REASON: /api/v1/goals is not yet in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).POST('/api/v1/goals', {
        body: data,
      })) as GoalApiResponse;

      if (!response.response.ok) {
        throw httpError('Failed to create goals', response.response);
      }

      // POST returns 201 Created with a Location header and no response body.
      return response.data ?? null;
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
      // REASON: /api/v1/goals is not yet in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).PUT('/api/v1/goals', {
        body: data,
      })) as GoalApiResponse;

      if (!response.response.ok) {
        throw httpError('Failed to update goals', response.response);
      }

      // PUT returns 204 No Content — no body is a success
      return response.data ?? null;
    },
    onSuccess: async () => {
      await refreshAfterSave(queryClient, [queryKeys.goals.detail()]);
    },
  });
}
