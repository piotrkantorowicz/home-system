import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getValidToken, withUrl, withAutomaticReconnect } = vi.hoisted(() => ({
  getValidToken: vi.fn<() => Promise<string | null>>(),
  withUrl: vi.fn(),
  withAutomaticReconnect: vi.fn(),
}));

vi.mock('@shared/api/tokenInterceptor', () => ({ getValidToken }));
vi.mock('@microsoft/signalr', () => ({
  HubConnectionState: { Disconnected: 'Disconnected' },
  LogLevel: { Information: 1, Warning: 2 },
  HubConnectionBuilder: class {
    withUrl = withUrl.mockReturnValue(this);
    withAutomaticReconnect = withAutomaticReconnect.mockReturnValue(this);
    configureLogging = () => this;
    build = () => ({ state: 'Disconnected', start: vi.fn(), stop: vi.fn() });
  },
}));

import { ensureNotificationConnection, shutdownNotificationConnection } from './notificationStream';

interface RetryPolicy {
  nextRetryDelayInMilliseconds: (context: { previousRetryCount: number }) => number | null;
}

describe('notification connection', () => {
  beforeEach(async () => {
    await ensureNotificationConnection();
  });

  afterEach(async () => {
    await shutdownNotificationConnection();
    vi.clearAllMocks();
  });

  it('connects again at once, then at most every 30 seconds, and never gives up', () => {
    const [policy] = withAutomaticReconnect.mock.calls[0] as [RetryPolicy];
    const delay = (previousRetryCount: number) =>
      policy.nextRetryDelayInMilliseconds({ previousRetryCount });

    expect([0, 1, 2, 3, 4, 5, 500].map(delay)).toEqual([0, 2000, 5000, 10000, 30000, 30000, 30000]);
  });

  it('sends the current token, and no request without one', async () => {
    const [, options] = withUrl.mock.calls[0] as [
      string,
      { accessTokenFactory: () => Promise<string> },
    ];

    getValidToken.mockResolvedValueOnce('fresh');
    await expect(options.accessTokenFactory()).resolves.toBe('fresh');

    getValidToken.mockResolvedValueOnce(null);
    await expect(options.accessTokenFactory()).rejects.toThrow('Not signed in');
  });
});
