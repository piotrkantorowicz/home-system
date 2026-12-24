import { httpError } from '@shared/api/httpError';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { api } from '../client';
import { notificationsQueryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

export type ChannelPreferencesDto = components['schemas']['ChannelPreferencesDto'];

export function channelPreferencesOptions() {
  return queryOptions({
    queryKey: notificationsQueryKeys.channelPreferences.detail(),
    queryFn: async (): Promise<ChannelPreferencesDto> => {
      const response = await api.GET('/api/notification-preferences');

      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- runtime errors are not reflected in the typed shape; data is undefined when the request fails
      if (response.error || !response.data) {
        throw httpError('Failed to fetch channel preferences', response.response);
      }

      return response.data;
    },
    staleTime: 60_000,
  });
}

export function useChannelPreferences() {
  return useQuery(channelPreferencesOptions());
}
