import { queryClient } from '@shared/api/queryClient';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryKeys } from '../queryKeys';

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
  useRecordSnack,
  useResetMeal,
  useUpdateMeal,
  useUpdateSnack,
  useValidateImport,
} from './useMeals';
import { useCreateProduct, useDeleteProduct, useUpdateProduct } from './useProducts';
import { useCreateProfile, useUpdateProfile } from './useProfile';
import { useChangeRecipeImage } from './useRecipeImage';
import {
  useCreateRecipe,
  useDeleteRecipe,
  useRecipe,
  useShareRecipe,
  useUpdateRecipe,
} from './useRecipes';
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
    'record a snack',
    () => {
      const m = useRecordSnack();
      return () => m.mutateAsync({} as never);
    },
  ],
  [
    'update a snack',
    () => {
      const m = useUpdateSnack();
      return () => m.mutateAsync({ id: 's1', data: {} as never });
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
  [
    'remove a photo',
    () => {
      const m = useChangeRecipeImage('u1');
      return () => m.mutateAsync({ id: 'r1', file: null });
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

// The real query client, because how it treats a lost connection is what is tested.
describe('a save or delete without a connection', () => {
  let requests: string[];
  let answer: () => Response;

  beforeEach(() => {
    requests = [];
    answer = () => HttpResponse.error();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    server.use(
      http.all('http://localhost:5050/api/*', ({ request }) => {
        requests.push(request.method);
        return answer();
      }),
    );
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it.each([...saves, ...others])('%s: fails at once and is not sent later', async (_, useSave) => {
    const { result } = renderHook(useSave, { wrapper: createWrapper(queryClient) });
    onlineManager.setOnline(false);
    const failed = vi.fn();
    result.current().catch(failed);
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalled();
    });

    requests = [];
    answer = () => new HttpResponse(null, { status: 204 });
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(requests.filter((method) => method !== 'GET')).toEqual([]);
  });

  it('does not share a recipe later when the connection drops while it is read', async () => {
    const { result } = renderHook(() => useShareRecipe('r1'), {
      wrapper: createWrapper(queryClient),
    });
    answer = () => {
      onlineManager.setOnline(false);
      return HttpResponse.error();
    };
    const failed = vi.fn();
    result.current.mutateAsync().catch(failed);
    await vi.waitFor(() => {
      expect(requests).toEqual(['GET']);
    });

    answer = () => HttpResponse.json({ id: 'r1', visibility: 'Private', ingredients: [] });
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalled();
    });
    expect(requests).not.toContain('PUT');
  });

  it('does not share a recipe later when the page already waits to load it again', async () => {
    const recipe = { id: 'r1', visibility: 'Private', ingredients: [] };
    answer = () => HttpResponse.json(recipe);
    const { result } = renderHook(
      () => ({ recipe: useRecipe('r1'), share: useShareRecipe('r1') }),
      { wrapper: createWrapper(queryClient) },
    );
    await vi.waitFor(() => {
      expect(result.current.recipe.isSuccess).toBe(true);
    });
    answer = () => HttpResponse.error();
    onlineManager.setOnline(false);
    void queryClient.invalidateQueries({ queryKey: queryKeys.recipes.all() });
    await vi.waitFor(() => {
      expect(queryClient.getQueryState(queryKeys.recipes.detail('r1'))?.fetchStatus).toBe('paused');
    });
    const failed = vi.fn();
    result.current.share.mutateAsync().catch(failed);
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalled();
    });
    expect(result.current.recipe.data).toEqual(recipe);

    answer = () => HttpResponse.json(recipe);
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(requests).not.toContain('PUT');
  });

  it.each([
    ['create a meal', ['meals', 'summary', 'shopping']],
    ['record a snack', ['meals', 'summary']],
  ])('%s: reads the lists again after a lost answer, without waiting', async (name, lists) => {
    const keys = {
      meals: queryKeys.meals.all(),
      summary: queryKeys.nutritionSummary.all(),
      shopping: queryKeys.shoppingList.all(),
    };
    const loaded: string[] = [];
    let isFirst = true;
    const load = (list: string) => {
      loaded.push(list);
      // The second time they never finish.
      return isFirst ? Promise.resolve([]) : new Promise(() => undefined);
    };
    const useSave = saves.find(([save]) => save === name)?.[1];
    if (!useSave) throw new Error(`no save called ${name}`);
    const { result } = renderHook(
      () => ({
        meals: useQuery({ queryKey: keys.meals, queryFn: () => load('meals') }),
        summary: useQuery({ queryKey: keys.summary, queryFn: () => load('summary') }),
        shopping: useQuery({ queryKey: keys.shopping, queryFn: () => load('shopping') }),
        save: useSave(),
      }),
      { wrapper: createWrapper(queryClient) },
    );
    await vi.waitFor(() => {
      expect(result.current.meals.isSuccess).toBe(true);
      expect(result.current.summary.isSuccess).toBe(true);
      expect(result.current.shopping.isSuccess).toBe(true);
    });
    isFirst = false;
    loaded.length = 0;

    await expect(result.current.save()).rejects.toThrow();

    expect(loaded.toSorted()).toEqual(lists.toSorted());
    expect(console.error).toHaveBeenCalledWith('Mutation error:', expect.any(Error));
  });

  it('keeps a save made online pending until the lists are loaded again', async () => {
    let load: (() => void) | undefined;
    let isFirst = true;
    const loadMeals = () => {
      if (!isFirst)
        return new Promise(
          (resolve) =>
            (load = () => {
              resolve([]);
            }),
        );
      isFirst = false;
      return Promise.resolve([]);
    };
    const { result } = renderHook(
      () => {
        const meals = useQuery({ queryKey: queryKeys.meals.all(), queryFn: loadMeals });
        return { meals, override: useOverrideMeal() };
      },
      { wrapper: createWrapper(queryClient) },
    );
    await vi.waitFor(() => {
      expect(result.current.meals.isSuccess).toBe(true);
    });
    answer = () => new HttpResponse(null, { status: 204 });
    const saved = vi.fn();
    void result.current.override.mutateAsync({ id: 'm1', data: {} as never }).then(saved);

    await vi.waitFor(() => {
      expect(load).toBeDefined();
    });
    expect(saved).not.toHaveBeenCalled();
    load?.();
    await vi.waitFor(() => {
      expect(saved).toHaveBeenCalled();
    });
  });

  it.each(saves.filter(([name]) => /goals|(complete|override|reset) a meal/.test(name)))(
    '%s: does not wait for the lists when the connection drops after the answer',
    async (_, useSave) => {
      const loadLists = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
      const { result } = renderHook(
        () => {
          useQuery({ queryKey: queryKeys.goals.detail(), queryFn: loadLists });
          useQuery({ queryKey: queryKeys.meals.all(), queryFn: loadLists });
          return useSave();
        },
        { wrapper: createWrapper(queryClient) },
      );
      answer = () => {
        onlineManager.setOnline(false);
        return new HttpResponse(null, { status: 204 });
      };
      const saved = vi.fn();
      void result.current().then(saved);

      await vi.waitFor(() => {
        expect(saved).toHaveBeenCalled();
      });
    },
  );
});
