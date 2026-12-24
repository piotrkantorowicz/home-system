import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { useSetShoppingCheck, useShoppingList } from './useShoppingList';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const BASE = 'http://localhost:5050';

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

describe('useShoppingList', () => {
  it('returns aggregated items for date range', async () => {
    server.use(
      http.get(`${BASE}/api/v1/meals/shopping-list`, () =>
        HttpResponse.json([
          { productId: 'p-1', productName: 'Flour', totalAmount: 500, unit: 'g' },
          { productId: 'p-2', productName: 'Eggs', totalAmount: 3, unit: 'piece' },
        ]),
      ),
    );

    const { result } = renderHook(() => useShoppingList({ from: '2024-01-15', to: '2024-01-21' }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.data).toHaveLength(2);
    expect(result.current.data?.[0]?.productName).toBe('Flour');
    expect(result.current.data?.[0]?.totalAmount).toBe(500);
    expect(result.current.data?.[0]?.unit).toBe('g');
  });

  it('returns empty array when no items for range', async () => {
    server.use(http.get(`${BASE}/api/v1/meals/shopping-list`, () => HttpResponse.json([])));

    const { result } = renderHook(() => useShoppingList({ from: '2024-01-15', to: '2024-01-21' }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.data).toHaveLength(0);
  });
});

describe('shared shopping list', () => {
  const range = { from: '2024-01-15', to: '2024-01-21' };
  const rows = (isChecked: boolean) => [
    { productId: 'p-1', productName: 'Flour', totalAmount: 500, unit: 'g', isChecked },
  ];

  afterEach(() => {
    vi.useRealTimers();
  });

  it('picks up ticks made by another member while open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let ticked = false;
    server.use(
      http.get(`${BASE}/api/v1/meals/shopping-list`, () => HttpResponse.json(rows(ticked))),
    );
    const { result } = renderHook(() => useShoppingList(range), { wrapper: createWrapper() });
    await waitFor(() => {
      expect(result.current.data?.[0]?.isChecked).toBe(false);
    });

    ticked = true;
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    await waitFor(() => {
      expect(result.current.data?.[0]?.isChecked).toBe(true);
    });
  });

  it('keeps an unsaved tick when a refetch returns the old state', async () => {
    let save: () => void = () => undefined;
    server.use(
      http.get(`${BASE}/api/v1/meals/shopping-list`, () => HttpResponse.json(rows(false))),
      http.put(`${BASE}/api/v1/meals/shopping-list/checks`, async () => {
        await new Promise<void>((resolve) => (save = resolve));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { result } = renderHook(
      () => ({ list: useShoppingList(range), check: useSetShoppingCheck(range) }),
      { wrapper: createWrapper() },
    );
    await waitFor(() => {
      expect(result.current.list.data).toHaveLength(1);
    });

    act(() => {
      result.current.check.mutate({ productId: 'p-1', unit: 'g', isChecked: true });
    });
    await act(async () => {
      await result.current.list.refetch();
    });

    expect(result.current.list.data?.[0]?.isChecked).toBe(true);
    act(() => {
      save();
    });
  });
});
