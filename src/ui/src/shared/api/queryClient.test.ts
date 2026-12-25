import { QueryObserver, focusManager, onlineManager } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { queryClient } from './queryClient';

describe('queryClient', () => {
  it('refetches when a page opens and when the app returns to the foreground', async () => {
    const queryFn = vi.fn().mockResolvedValue('data');
    const observer = new QueryObserver(queryClient, { queryKey: ['shared'], queryFn });
    queryClient.mount();

    const leave = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().isFetching).toBe(false);
    });
    leave();
    const close = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(queryFn).toHaveBeenCalledTimes(2);
      expect(observer.getCurrentResult().isFetching).toBe(false);
    });

    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await vi.waitFor(() => {
      expect(queryFn).toHaveBeenCalledTimes(3);
    });

    close();
    queryClient.unmount();
    queryClient.clear();
    focusManager.setFocused(undefined);
  });

  it('fails a first load while offline, and loads by itself once back online', async () => {
    const queryFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const observer = new QueryObserver(queryClient, {
      queryKey: ['offline'],
      queryFn,
      retry: false,
    });
    queryClient.mount();
    onlineManager.setOnline(false);
    const close = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().isError).toBe(true);
    });

    queryFn.mockResolvedValue('data');
    onlineManager.setOnline(true);
    await vi.waitFor(() => {
      expect(observer.getCurrentResult().data).toBe('data');
    });

    close();
    queryClient.unmount();
    queryClient.clear();
  });
});
