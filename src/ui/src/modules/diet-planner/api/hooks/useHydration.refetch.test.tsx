import { queryClient } from '@shared/api/queryClient';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { useHydrationConfig } from './useHydration';
import { useNutritionSummary } from './useMeals';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

// Real query client and real hook: the hook has to pass the HTTP status on for this to work.
describe('refetch after access is lost', () => {
  afterEach(() => {
    queryClient.clear();
  });

  it.each([
    ['hydration/config', (): { isSuccess: boolean; isError: boolean } => useHydrationConfig()],
    [
      'meals/nutrition-summary',
      () => useNutritionSummary({ from: '2026-01-01', to: '2026-01-07' }),
    ],
  ])('fails the %s query', async (path, useData) => {
    let status = 200;
    server.use(
      http.get(`http://localhost:5050/api/v1/${path}`, () =>
        status === 200
          ? HttpResponse.json([])
          : HttpResponse.json({ title: 'Forbidden' }, { status }),
      ),
    );
    const { result } = renderHook(useData, {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    status = 403;
    await act(() => queryClient.refetchQueries());

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
  });
});
