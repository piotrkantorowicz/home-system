import { renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { useCreateGoals, useUpdateGoals } from './useGoals';
import { useDeleteWaterIntake, useLogWaterIntake, useUpdateHydrationConfig } from './useHydration';
import { useDeleteProduct } from './useProducts';
import { useDeleteRecipe } from './useRecipes';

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
