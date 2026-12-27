import { renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { useUpdateDietReminderSettings } from './useDietReminderSettings';
import { useCreateGoals, useUpdateGoals } from './useGoals';
import { useDeleteWaterIntake, useLogWaterIntake, useUpdateHydrationConfig } from './useHydration';
import { useUpdateMealSchedule } from './useMealSchedule';
import {
  useBulkCompleteMeals,
  useCompleteMeal,
  useCreateMeal,
  useDeleteMeal,
  useExecuteImport,
  useOverrideMeal,
  useResetMeal,
  useUpdateMeal,
  useValidateImport,
} from './useMeals';
import { useCreateProduct, useDeleteProduct, useUpdateProduct } from './useProducts';
import { useCreateProfile, useUpdateProfile } from './useProfile';
import { useCreateRecipe, useDeleteRecipe, useShareRecipe, useUpdateRecipe } from './useRecipes';
import { useClearShoppingChecks, useSetShoppingCheck } from './useShoppingList';
import { useDeleteWeightEntry, useLogWeightEntry } from './useWeightEntries';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const goals = {
  dailyCalorieTarget: 2000,
  proteinGrams: null,
  carbsGrams: null,
  fatGrams: null,
  fiberGrams: null,
};
const range = { from: '2026-01-01', to: '2026-01-07' };
const config = { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true };

const saves: [name: string, useSave: () => () => Promise<unknown>][] = [
  [
    'create goals',
    () => {
      const m = useCreateGoals();
      return () => m.mutateAsync(goals);
    },
  ],
  [
    'update goals',
    () => {
      const m = useUpdateGoals();
      return () => m.mutateAsync(goals);
    },
  ],
  [
    'water settings',
    () => {
      const m = useUpdateHydrationConfig();
      return () => m.mutateAsync(config);
    },
  ],
  [
    'log water',
    () => {
      const m = useLogWaterIntake();
      return () => m.mutateAsync({ date: '2026-01-01', amountMl: 250 });
    },
  ],
  [
    'delete a water entry',
    () => {
      const m = useDeleteWaterIntake();
      return () => m.mutateAsync({ id: 'w1', date: '2026-01-01' });
    },
  ],
  [
    'delete a product',
    () => {
      const m = useDeleteProduct();
      return () => m.mutateAsync({ id: 'p1' });
    },
  ],
  [
    'delete a recipe',
    () => {
      const m = useDeleteRecipe();
      return () => m.mutateAsync({ id: 'r1' });
    },
  ],
  [
    'create a product',
    () => {
      const m = useCreateProduct();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'update a product',
    () => {
      const m = useUpdateProduct('p1');
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'create a recipe',
    () => {
      const m = useCreateRecipe();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'update a recipe',
    () => {
      const m = useUpdateRecipe('r1');
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'create a meal',
    () => {
      const m = useCreateMeal();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'update a meal',
    () => {
      const m = useUpdateMeal();
      return () => m.mutateAsync({ id: 'm1', data: {} as never });
    },
  ],
  [
    'complete a meal',
    () => {
      const m = useCompleteMeal();
      return () => m.mutateAsync('m1');
    },
  ],
  [
    'override a meal',
    () => {
      const m = useOverrideMeal();
      return () => m.mutateAsync({ id: 'm1', data: {} as never });
    },
  ],
  [
    'reset a meal',
    () => {
      const m = useResetMeal();
      return () => m.mutateAsync('m1');
    },
  ],
  [
    'complete a day',
    () => {
      const m = useBulkCompleteMeals();
      return () => m.mutateAsync({ date: '2026-01-01' });
    },
  ],
  [
    'delete a meal',
    () => {
      const m = useDeleteMeal();
      return () => m.mutateAsync('m1');
    },
  ],
  [
    'create a profile',
    () => {
      const m = useCreateProfile();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'update a profile',
    () => {
      const m = useUpdateProfile();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'reminder settings',
    () => {
      const m = useUpdateDietReminderSettings();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'meal times',
    () => {
      const m = useUpdateMealSchedule();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'tick a shopping item',
    () => {
      const m = useSetShoppingCheck(range);
      return () => m.mutateAsync({ productId: 'p1', unit: 'g', isChecked: true });
    },
  ],
  [
    'untick all shopping items',
    () => {
      const m = useClearShoppingChecks(range);
      return () => m.mutateAsync();
    },
  ],
  [
    'log a weight',
    () => {
      const m = useLogWeightEntry();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'delete a weight',
    () => {
      const m = useDeleteWeightEntry();
      return () => m.mutateAsync('w1');
    },
  ],
];

// Their messages have another wording.
const others: typeof saves = [
  [
    'check an import',
    () => {
      const m = useValidateImport();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'import a plan',
    () => {
      const m = useExecuteImport();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'share a recipe that is gone',
    () => {
      const m = useShareRecipe('r1');
      return () => m.mutateAsync();
    },
  ],
];

describe('a save or delete that the server refused without a body', () => {
  // With the header openapi-fetch leaves `error` undefined, without it the error is ''.
  const headers = [{ 'Content-Length': '0' }, undefined];
  const cases = saves.flatMap(([name, useSave]) =>
    headers.map((header) => ({ name, useSave, header })),
  );

  it.each(cases)('$name, $header: fails', async ({ useSave, header }) => {
    server.use(
      http.all(
        'http://localhost:5050/api/*',
        () => new HttpResponse(null, { status: 500, ...(header && { headers: header }) }),
      ),
    );
    const { result } = renderHook(useSave, { wrapper: createWrapper() });

    // Not toThrow: it also accepts a rejection with ''.
    await expect(result.current()).rejects.toMatchObject({
      message: expect.stringMatching(/^Failed to/) as string,
    });
  });
});

// The household module reads the status to find out that somebody was removed from the household.
describe('a save or delete that was refused', () => {
  const answers = [
    {
      answer: 'a problem body',
      body: (status: number) => HttpResponse.json({ status }, { status }),
    },
    {
      answer: 'a body without a status',
      body: (status: number) => HttpResponse.json({}, { status }),
    },
    { answer: 'no body', body: (status: number) => new HttpResponse(null, { status }) },
  ];
  const cases = [...saves, ...others].flatMap(([name, useSave]) =>
    answers.map((answer) => ({ name, useSave, ...answer })),
  );

  it.each(cases)('$name, $answer: carries the status', async ({ useSave, body }) => {
    server.use(http.all('http://localhost:5050/api/*', () => body(404)));
    const { result } = renderHook(useSave, { wrapper: createWrapper() });

    await expect(result.current()).rejects.toMatchObject({ status: 404 });
  });
});
