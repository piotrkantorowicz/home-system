import { queryClient } from '@shared/api/queryClient';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { useHydrationConfig } from './useHydration';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

// Real query client and real hook: the hook has to pass the HTTP status on for this to work.
describe('hydration config refetch', () => {
  afterEach(() => {
    queryClient.clear();
  });

  it('fails once access is lost', async () => {
    let status = 200;
    server.use(
      http.get('http://localhost:5050/api/v1/hydration/config', () =>
        status === 200
          ? HttpResponse.json({ dailyWaterTargetMl: 2100 })
          : HttpResponse.json({ title: 'Forbidden' }, { status }),
      ),
    );
    const { result } = renderHook(() => useHydrationConfig(), {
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
