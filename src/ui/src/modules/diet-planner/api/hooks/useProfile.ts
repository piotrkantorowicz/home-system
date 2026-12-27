import { httpError } from '@shared/api/httpError';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

export type UserProfileDto = components['schemas']['UserProfileDto'];
export type ProfileRequest = components['schemas']['ProfileRequest'];

export function profileOptions() {
  return queryOptions({
    queryKey: queryKeys.profile.detail(),
    queryFn: async (): Promise<UserProfileDto | null> => {
      const response = await api.GET('/api/v1/profile');

      if (response.response.status === 404) {
        return null;
      }

      if (!response.response.ok) {
        throw httpError('Failed to fetch profile', response.response);
      }

      return response.data ?? null;
    },
  });
}

export function useProfile() {
  return useQuery(profileOptions());
}

export function useCreateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: ProfileRequest) => {
      const response = await api.POST('/api/v1/profile', { body: data });

      if (!response.response.ok) {
        throw httpError('Failed to create profile', response.response);
      }

      return response.data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.detail() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.weightPrediction.all() });
    },
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: ProfileRequest) => {
      const response = await api.PUT('/api/v1/profile', { body: data });

      if (!response.response.ok) {
        throw httpError('Failed to update profile', response.response);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile.detail() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.weightPrediction.all() });
    },
  });
}
