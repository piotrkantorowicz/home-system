import { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { queryKeys } from '../queryKeys';

import {
  useCreateMeal,
  useDeleteMeal,
  useMeals,
  useNutritionSummary,
  useRecordSnack,
  useUpdateMeal,
  useUpdateSnack,
} from './useMeals';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const BASE = 'http://localhost:5050';

// Silence auth logs — no real OIDC context in tests
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('useMeals', () => {
  it("keeps the previous week while paging but not another person's meals", async () => {
    server.use(
      http.get(`${BASE}/api/v1/meals`, async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('From') !== '2024-01-15') await new Promise(() => undefined);
        return HttpResponse.json([{ id: 'adult-meal', actualProducts: [] }]);
      }),
    );
    const { result, rerender } = renderHook(
      (params: { from: string; personId?: string }) => useMeals(params),
      { wrapper: createWrapper(), initialProps: { from: '2024-01-15', personId: 'adult-1' } },
    );
    await waitFor(() => {
      expect(result.current.data).toHaveLength(1);
    });

    rerender({ from: '2024-01-22', personId: 'adult-1' });
    expect(result.current.data).toHaveLength(1);

    rerender({ from: '2024-01-22', personId: 'kid-1' });
    expect(result.current.data).toBeUndefined();
  });

  it("names another person's private recipe in the app's language", async () => {
    const hidden = { recipeName: 'Private recipe', recipeHidden: true, actualProducts: [] };
    server.use(
      http.get(`${BASE}/api/v1/meals`, () =>
        HttpResponse.json([
          {
            id: 'open',
            recipeName: 'Soup',
            recipeHidden: false,
            actualRecipe: null,
            actualProducts: [],
          },
          { id: 'planned', ...hidden, actualRecipe: null },
          {
            id: 'eaten',
            recipeName: 'Soup',
            recipeHidden: false,
            actualRecipe: {
              id: 'r2',
              name: 'Private recipe',
              image: null,
              hidden: true,
              available: false,
            },
            actualProducts: [],
          },
        ]),
      ),
    );
    const { result } = renderHook(() => useMeals(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.data).toHaveLength(3);
    });
    expect(result.current.data?.map((m) => [m.recipeName, m.actualRecipe?.name])).toEqual([
      ['Soup', undefined],
      ['calendar.private_recipe', undefined],
      ['Soup', 'calendar.private_recipe'],
    ]);
  });

  it("names another person's private products in the app's language", async () => {
    const line = { amount: 1, unit: 'g' };
    server.use(
      http.get(`${BASE}/api/v1/meals`, () =>
        HttpResponse.json([
          {
            id: 'eaten',
            recipeName: 'Soup',
            actualRecipe: null,
            actualProducts: [
              { ...line, id: 'l1', productName: 'Banana', hidden: false },
              { ...line, id: 'l2', productName: 'Private product', hidden: true },
            ],
          },
        ]),
      ),
    );
    const { result } = renderHook(() => useMeals(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.data).toHaveLength(1);
    });
    expect(result.current.data?.[0]?.actualProducts.map((p) => p.productName)).toEqual([
      'Banana',
      'calendar.private_product',
    ]);
  });

  it('returns meals for date range', async () => {
    const { result } = renderHook(() => useMeals({ from: '2024-01-15', to: '2024-01-15' }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(Array.isArray(result.current.data)).toBe(true);
    expect(result.current.data).toHaveLength(1);
  });

  it('returns empty array when no meals in range', async () => {
    server.use(http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json([])));

    const { result } = renderHook(() => useMeals(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.data).toHaveLength(0);
  });
});

function createProductionClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 1000 * 60 * 5,
      },
    },
  });
}

it('asks for the nutrition summary of the range and turns strings into numbers', async () => {
  let query = '';
  server.use(
    http.get(`${BASE}/api/v1/meals/nutrition-summary`, ({ request }) => {
      query = new URL(request.url).search;
      return HttpResponse.json([
        {
          date: '2024-01-15',
          calories: '450.5',
          protein: '20',
          carbs: '60',
          fat: '10',
          fiber: '5',
        },
      ]);
    }),
  );
  const { result } = renderHook(
    () => useNutritionSummary({ from: '2024-01-15', to: '2024-01-21' }),
    { wrapper: createWrapper() },
  );

  await waitFor(() => {
    expect(result.current.data).toEqual([
      { date: '2024-01-15', calories: 450.5, protein: 20, carbs: 60, fat: 10, fiber: 5 },
    ]);
  });
  expect(query).toBe('?From=2024-01-15&To=2024-01-21');
});

describe('nutrition summary cache invalidation', () => {
  const range = { from: '2024-01-15', to: '2024-01-21' };

  beforeEach(() => {
    server.use(
      http.get(`${BASE}/api/v1/meals/nutrition-summary`, () =>
        HttpResponse.json([
          { date: '2024-01-15', calories: 450, protein: 20, carbs: 60, fat: 10, fiber: 5 },
        ]),
      ),
      http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json([])),
      http.delete(`${BASE}/api/v1/meals/:id`, () => new HttpResponse(null, { status: 204 })),
      http.post(`${BASE}/api/v1/meals`, () => HttpResponse.json('new-meal-id', { status: 201 })),
      http.put(`${BASE}/api/v1/meals/:id`, () => new HttpResponse(null, { status: 204 })),
    );
  });

  it('invalidateQueries refreshes nutrition summary data', async () => {
    const client = createProductionClient();
    const wrapper = createWrapper(client);

    const { result } = renderHook(() => useNutritionSummary(range), { wrapper });

    await waitFor(() => {
      expect(result.current.data?.[0]?.calories).toBe(450);
    });

    server.use(http.get(`${BASE}/api/v1/meals/nutrition-summary`, () => HttpResponse.json([])));

    act(() => {
      void client.invalidateQueries({ queryKey: queryKeys.nutritionSummary.all() });
    });

    await waitFor(() => {
      expect(result.current.data).toEqual([]);
    });
  });

  it('useDeleteMeal invalidates nutrition summary', async () => {
    const client = createProductionClient();
    const wrapper = createWrapper(client);

    const { result: nutritionResult } = renderHook(() => useNutritionSummary(range), { wrapper });
    const { result: deleteResult } = renderHook(() => useDeleteMeal(), { wrapper });

    await waitFor(() => {
      expect(nutritionResult.current.data?.[0]?.calories).toBe(450);
    });

    server.use(http.get(`${BASE}/api/v1/meals/nutrition-summary`, () => HttpResponse.json([])));

    await act(async () => {
      await deleteResult.current.mutateAsync('some-meal-id');
    });

    await waitFor(() => {
      expect(nutritionResult.current.data).toEqual([]);
    });
  });

  it('useCreateMeal invalidates nutrition summary', async () => {
    const client = createProductionClient();
    const wrapper = createWrapper(client);

    const { result: nutritionResult } = renderHook(() => useNutritionSummary(range), { wrapper });
    const { result: createResult } = renderHook(() => useCreateMeal(), { wrapper });

    await waitFor(() => {
      expect(nutritionResult.current.data?.[0]?.calories).toBe(450);
    });

    server.use(
      http.get(`${BASE}/api/v1/meals/nutrition-summary`, () =>
        HttpResponse.json([
          { date: '2024-01-15', calories: 900, protein: 40, carbs: 120, fat: 20, fiber: 10 },
        ]),
      ),
    );

    await act(async () => {
      await createResult.current.mutateAsync({
        date: '2024-01-15',
        mealSlotId: '55555555-5555-5555-5555-555555555555',
        recipeId: 'recipe-1',
        servings: 2,
        notes: '',
        mealTime: null,
        sequenceOrder: null,
      });
    });

    await waitFor(() => {
      expect(nutritionResult.current.data?.[0]?.calories).toBe(900);
    });
  });

  it('useUpdateMeal invalidates nutrition summary', async () => {
    const client = createProductionClient();
    const wrapper = createWrapper(client);

    const { result: nutritionResult } = renderHook(() => useNutritionSummary(range), { wrapper });
    const { result: updateResult } = renderHook(() => useUpdateMeal(), { wrapper });

    await waitFor(() => {
      expect(nutritionResult.current.data?.[0]?.calories).toBe(450);
    });

    server.use(
      http.get(`${BASE}/api/v1/meals/nutrition-summary`, () =>
        HttpResponse.json([
          { date: '2024-01-15', calories: 600, protein: 30, carbs: 80, fat: 15, fiber: 7 },
        ]),
      ),
    );

    await act(async () => {
      await updateResult.current.mutateAsync({
        id: 'meal-1',
        data: {
          date: '2024-01-15',
          mealSlotId: '55555555-5555-5555-5555-555555555555',
          recipeId: 'recipe-1',
          servings: 3,
          notes: '',
          mealTime: null,
          sequenceOrder: null,
        },
      });
    });

    await waitFor(() => {
      expect(nutritionResult.current.data?.[0]?.calories).toBe(600);
    });
  });

  it.each(['recorded', 'changed'])('a snack that is %s refreshes the summary', async (how) => {
    const wrapper = createWrapper(createProductionClient());
    const { result: summary } = renderHook(() => useNutritionSummary(range), { wrapper });
    const { result: record } = renderHook(() => useRecordSnack(), { wrapper });
    const { result: update } = renderHook(() => useUpdateSnack(), { wrapper });
    await waitFor(() => {
      expect(summary.current.data?.[0]?.calories).toBe(450);
    });
    server.use(
      http.get(`${BASE}/api/v1/meals/nutrition-summary`, () => HttpResponse.json([])),
      http.post(`${BASE}/api/v1/meals/snacks`, () => HttpResponse.json('snack-1', { status: 201 })),
      http.put(`${BASE}/api/v1/meals/snacks/:id`, () => new HttpResponse(null, { status: 204 })),
    );
    const data = {
      date: '2024-01-15',
      mealSlotId: '55555555-5555-5555-5555-555555555555',
      products: [{ productId: 'banana', amount: 1, unit: 'piece' }],
      notes: null,
      mealTime: null,
    };

    await act(async () => {
      if (how === 'recorded') await record.current.mutateAsync({ ...data, personId: null });
      else await update.current.mutateAsync({ id: 'snack-1', data });
    });

    await waitFor(() => {
      expect(summary.current.data).toEqual([]);
    });
  });
});

describe('nutrition summary failures', () => {
  it('reports an API failure instead of an empty successful summary', async () => {
    server.use(
      http.get(`${BASE}/api/v1/meals/nutrition-summary`, () =>
        HttpResponse.json({}, { status: 500 }),
      ),
    );
    const { result } = renderHook(
      () => useNutritionSummary({ from: '2024-01-15', to: '2024-01-15' }),
      { wrapper: createWrapper() },
    );
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
  });
});
