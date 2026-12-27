import { renderHook } from '@testing-library/react';

import { useSingleFlight } from './useSingleFlight';

describe('useSingleFlight', () => {
  it('ignores a call while the previous one is still going', async () => {
    const { result } = renderHook(() => useSingleFlight());
    const first = Promise.withResolvers<undefined>();
    const action = vi.fn(() => first.promise);

    const running = result.current(action);
    await result.current(action);
    expect(action).toHaveBeenCalledOnce();

    first.resolve(undefined);
    await running;
    await result.current(action);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('runs again after a failure', async () => {
    const { result } = renderHook(() => useSingleFlight());
    const action = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);

    await expect(result.current(action)).rejects.toThrow('offline');
    await result.current(action);

    expect(action).toHaveBeenCalledTimes(2);
  });
});
