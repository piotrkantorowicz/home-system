import { httpError } from '@shared/api/httpError';
import {
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { api } from '../client';
import { queryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

export interface HydrationConfigDto {
  id: string;
  personId: string;
  dailyWaterTargetMl: number;
  glassSizeMl: number;
  trackWaterIntake: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WaterIntakeEntryDto {
  id: string;
  amountMl: number;
  timestamp: string;
  note: string | null;
}

export interface WaterIntakeListDto {
  date: string;
  totalMl: number;
  entries: WaterIntakeEntryDto[];
}

export interface UpdateHydrationConfigData {
  dailyWaterTargetMl: number;
  glassSizeMl: number;
  trackWaterIntake: boolean;
}

export interface LogWaterIntakeData {
  date: string;
  amountMl: number;
  note?: string;
}

// The API types let a number be written as a string too; the app counts with numbers.
function toHydrationConfig(
  config: components['schemas']['HydrationConfigDto'],
): HydrationConfigDto {
  return {
    ...config,
    dailyWaterTargetMl: Number(config.dailyWaterTargetMl),
    glassSizeMl: Number(config.glassSizeMl),
  };
}

function toWaterIntakeList(list: components['schemas']['WaterIntakeListDto']): WaterIntakeListDto {
  return {
    ...list,
    totalMl: Number(list.totalMl),
    entries: list.entries.map((entry) => ({ ...entry, amountMl: Number(entry.amountMl) })),
  };
}

export function hydrationConfigOptions() {
  return queryOptions({
    queryKey: queryKeys.hydration.config(),
    queryFn: async (): Promise<HydrationConfigDto | null> => {
      const response = await api.GET('/api/v1/hydration/config');

      // An error answer may have no body, and then no `error`: it must not pass for "never saved".
      if (!response.response.ok)
        throw httpError('Failed to fetch hydration config', response.response);

      return response.data ? toHydrationConfig(response.data) : null;
    },
  });
}

export function useHydrationConfig() {
  return useQuery(hydrationConfigOptions());
}

export function useUpdateHydrationConfig() {
  const queryClient = useQueryClient();

  return useMutation({
    networkMode: 'always',
    mutationFn: async (data: UpdateHydrationConfigData) => {
      const response = await api.PUT('/api/v1/hydration/config', {
        body: data,
      });

      if (!response.response.ok) {
        throw httpError('Failed to update hydration config', response.response);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.hydration.config() });
    },
  });
}

export function waterIntakeOptions(date: string) {
  return queryOptions({
    queryKey: queryKeys.hydration.intake(date),
    queryFn: async (): Promise<WaterIntakeListDto | null> => {
      const response = await api.GET('/api/v1/hydration/intake', {
        params: { query: { date } },
      });

      if (!response.response.ok) throw httpError('Failed to fetch water intake', response.response);

      return response.data ? toWaterIntakeList(response.data) : null;
    },
  });
}

export function useWaterIntake(date: string) {
  return useQuery(waterIntakeOptions(date));
}

/** One intake query per day (existing endpoint, seven bounded days); shares cache keys with `useWaterIntake`. */
export function useWaterDays(dates: string[]) {
  return useQueries({ queries: dates.map((date) => waterIntakeOptions(date)) });
}

export function useLogWaterIntake() {
  const queryClient = useQueryClient();

  return useMutation({
    // Offline it fails and says so; paused, the button would stay disabled without a word.
    networkMode: 'always',
    mutationFn: async (data: LogWaterIntakeData) => {
      const response = await api.POST('/api/v1/hydration/intake', {
        // REASON: the generated type demands a note, but the API takes an entry without one.
        body: data as components['schemas']['LogWaterIntakeRequest'],
      });

      if (!response.response.ok) {
        throw httpError('Failed to log water intake', response.response);
      }

      return response.data;
    },
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.hydration.intake(variables.date) });
    },
  });
}

export function useDeleteWaterIntake() {
  const queryClient = useQueryClient();

  return useMutation({
    // Offline it fails and says so; paused, the button would stay disabled without a word.
    networkMode: 'always',
    mutationFn: async ({ id, date }: { id: string; date: string }) => {
      const response = await api.DELETE('/api/v1/hydration/intake/{id}', {
        params: { path: { id } },
      });

      if (!response.response.ok) {
        throw httpError('Failed to delete water intake entry', response.response);
      }

      return date;
    },
    onSuccess: (date) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.hydration.intake(date) });
    },
  });
}
