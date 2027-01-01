import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { close, openNotificationStream } = vi.hoisted(() => ({
  close: vi.fn(),
  openNotificationStream: vi.fn(),
}));
vi.mock('../notificationStream', () => ({ openNotificationStream }));

import { useNotificationStream } from './useNotificationStream';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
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
