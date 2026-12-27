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

export interface HydrationConfigDto {
  id: string;
  userId: string;
  dailyWaterTargetMl: number;
  glassSizeMl: number;
  trackWaterIntake: boolean;
  createdAt: string;
  updatedAt: string | null;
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

interface HydrationConfigApiResponse {
  data?: HydrationConfigDto;
  response: Response;
}

interface WaterIntakeApiResponse {
  data?: WaterIntakeListDto;
  response: Response;
}

interface LogWaterIntakeApiResponse {
  data?: string;
  response: Response;
}

interface DeleteWaterIntakeApiResponse {
  data?: undefined;
  response: Response;
}

interface UpdateHydrationConfigApiResponse {
  data?: HydrationConfigDto;
  response: Response;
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

export function hydrationConfigOptions() {
  return queryOptions({
    queryKey: queryKeys.hydration.config(),
    queryFn: async (): Promise<HydrationConfigDto | null> => {
      // REASON: /api/v1/hydration/config is not in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).GET(
        '/api/v1/hydration/config',
      )) as HydrationConfigApiResponse;

      // An error answer may have no body, and then no `error`: it must not pass for "never saved".
      if (!response.response.ok)
        throw httpError('Failed to fetch hydration config', response.response);

      return response.data ?? null;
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
      // REASON: /api/v1/hydration/config is not in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).PUT('/api/v1/hydration/config', {
        body: data,
      })) as UpdateHydrationConfigApiResponse;

      if (!response.response.ok) {
        throw httpError('Failed to update hydration config', response.response);
      }

      return response.data;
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
      // REASON: /api/v1/hydration/intake is not in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).GET('/api/v1/hydration/intake', {
        params: { query: { date } },
      })) as WaterIntakeApiResponse;

      if (!response.response.ok) throw httpError('Failed to fetch water intake', response.response);

      return response.data ?? null;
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
      // REASON: /api/v1/hydration/intake is not in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).POST('/api/v1/hydration/intake', {
        body: data,
      })) as LogWaterIntakeApiResponse;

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
      // REASON: /api/v1/hydration/intake/{id} is not in the generated openapi schema — regenerate schema to remove this cast
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
      const response = (await (api as any).DELETE(
        `/api/v1/hydration/intake/${id}`,
      )) as DeleteWaterIntakeApiResponse;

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
