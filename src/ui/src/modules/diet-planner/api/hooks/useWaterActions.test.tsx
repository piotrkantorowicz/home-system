import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useWaterActions } from './useWaterActions';

const mocks = vi.hoisted(() => ({
  log: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock('./useHydration', () => ({
  useLogWaterIntake: () => ({ mutateAsync: mocks.log }),
  useDeleteWaterIntake: () => ({ mutateAsync: mocks.remove }),
}));
vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: mocks.success, error: mocks.error }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { amount?: string }) => (opts?.amount ? `${key} ${opts.amount}` : key),
    i18n: { language: 'en' },
  }),
}));
beforeEach(() => vi.resetAllMocks());

describe('useWaterActions', () => {
  it('blocks duplicate pending amounts while allowing other amounts and settling both', async () => {
    let finish: (id: string) => void = () => undefined;
    mocks.log.mockImplementation(({ amountMl }: { amountMl: number }) =>
      amountMl === 250
        ? new Promise<string>((resolve) => {
            finish = resolve;
          })
        : Promise.resolve('large'),
    );
    const { result } = renderHook(() => useWaterActions('2026-09-03'));
    act(() => {
      result.current.add(250);
      result.current.add(250);
      result.current.add(500);
    });
    expect(mocks.log).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(result.current.pendingKeys.has('add-500')).toBe(false);
    });
    expect(result.current.pendingKeys.has('add-250')).toBe(true);
    act(() => {
      finish('small');
    });
    await waitFor(() => {
      expect(result.current.pendingKeys.size).toBe(0);
    });
    expect(result.current.pendingKeys.size).toBe(0);
    expect(mocks.success).toHaveBeenCalledTimes(2);
  });
  it('names the logged amount in the chosen unit', async () => {
    mocks.log.mockResolvedValue('new-entry');
    const { result: preferences } = renderHook(() => usePreferences());
    act(() => {
      preferences.current.set('volumeUnit', 'oz');
    });
    const { result } = renderHook(() => useWaterActions('2026-09-03'));
    act(() => {
      result.current.add(250);
    });
    await waitFor(() => {
      expect(mocks.success).toHaveBeenCalledWith('hydration.log_success 8 oz', expect.anything());
    });
    act(__resetPreferences);
  });
  it('says that nothing was saved because the device is offline', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mocks.log.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useWaterActions('2026-09-03'));
    act(() => {
      result.current.add(250);
    });
    await waitFor(() => {
      expect(mocks.error).toHaveBeenCalledWith('hydration.offline_error');
    });
    expect(result.current.pendingKeys.size).toBe(0);
    onLine.mockRestore();
  });
  it('undo deletes exactly the returned ID and reports deletion failure', async () => {
    mocks.log.mockResolvedValue('new-entry');
    mocks.remove.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useWaterActions('2026-09-03'));
    act(() => {
      result.current.add(250);
    });
    await waitFor(() => {
      expect(mocks.success).toHaveBeenCalled();
    });
    const options = mocks.success.mock.calls[0]?.[1] as { action: { onClick: () => void } };
    act(() => {
      options.action.onClick();
    });
    await waitFor(() => {
      expect(mocks.error).toHaveBeenCalledWith('hydration.delete_error');
    });
    expect(mocks.remove).toHaveBeenCalledWith({ id: 'new-entry', date: '2026-09-03' });
  });
});
