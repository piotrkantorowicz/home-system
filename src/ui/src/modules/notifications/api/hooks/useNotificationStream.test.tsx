import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { close, openNotificationStream } = vi.hoisted(() => ({
  close: vi.fn(),
  openNotificationStream: vi.fn<(onChange: () => void) => () => void>(),
}));
vi.mock('../notificationStream', () => ({ openNotificationStream }));

import { notificationsQueryKeys } from '../queryKeys';

import { useNotificationStream } from './useNotificationStream';

const queryClient = new QueryClient();
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  openNotificationStream.mockReturnValue(close);
});

it('closes the stream when the signed-in part of the app goes away', () => {
  const { unmount } = renderHook(
    () => {
      useNotificationStream(true);
    },
    { wrapper },
  );
  expect(openNotificationStream).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();

  unmount();
  expect(close).toHaveBeenCalledTimes(1);
});

it('opens no stream while nobody is signed in', () => {
  renderHook(
    () => {
      useNotificationStream(false);
    },
    { wrapper },
  );
  expect(openNotificationStream).not.toHaveBeenCalled();
});

it('loads the list and the unread count again after a change', () => {
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  renderHook(
    () => {
      useNotificationStream(true);
    },
    { wrapper },
  );
  openNotificationStream.mock.calls[0]?.[0]();

  expect(invalidate).toHaveBeenCalledWith({
    queryKey: notificationsQueryKeys.notifications.all(),
  });
});
