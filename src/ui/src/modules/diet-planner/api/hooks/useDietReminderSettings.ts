import { httpError } from '@shared/api/httpError';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

export type DietReminderSettingsDto = components['schemas']['DietReminderSettingsDto'];
export type DietReminderSettingsRequest = components['schemas']['DietReminderSettingsRequest'];

export function dietReminderSettingsOptions() {
  return queryOptions({
    queryKey: queryKeys.dietReminderSettings.detail(),
    queryFn: async (): Promise<DietReminderSettingsDto | null> => {
      const response = await api.GET('/api/v1/diet-reminder-settings');

      // Never saved: a suggestion to accept, not an error.
      if (response.response.status === 404) return null;

      if (!response.response.ok) {
        throw httpError('Failed to fetch diet reminder settings', response.response);
      }

      return response.data ?? null;
    },
  });
}

export function useDietReminderSettings() {
  return useQuery(dietReminderSettingsOptions());
}

export function useUpdateDietReminderSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: DietReminderSettingsRequest) => {
      const response = await api.PUT('/api/v1/diet-reminder-settings', { body: data });

      if (!response.response.ok) {
        throw httpError('Failed to update diet reminder settings', response.response);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.dietReminderSettings.detail() });
    },
  });
}
