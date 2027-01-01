import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getValidToken, withUrl, withAutomaticReconnect, connection } = vi.hoisted(() => ({
  getValidToken: vi.fn<() => Promise<string | null>>(),
  withUrl: vi.fn(),
  withAutomaticReconnect: vi.fn(),
  connection: {
    start: vi.fn<() => Promise<void>>(),
    stop: vi.fn<() => Promise<void>>(),
    invoke: vi.fn<(method: string, deliveryId: string) => Promise<void>>(),
    on: vi.fn<(method: string, handler: (payload: { deliveryId: string }) => void) => void>(),
    onclose: vi.fn<(handler: () => void) => void>(),
    onreconnected: vi.fn<(handler: () => void) => void>(),
  },
}));

vi.mock('@shared/api/tokenInterceptor', () => ({ getValidToken }));
vi.mock('@microsoft/signalr', () => ({
  LogLevel: { Information: 1, Warning: 2 },
  HubConnectionBuilder: class {
    withUrl = withUrl.mockReturnValue(this);
    withAutomaticReconnect = withAutomaticReconnect.mockReturnValue(this);
    configureLogging = () => this;
    build = () => connection;
  },
}));

import { openNotificationStream } from './notificationStream';

interface RetryPolicy {
  nextRetryDelayInMilliseconds: (context: { previousRetryCount: number }) => number | null;
}

describe('notification stream', () => {
  const onChange = vi.fn();
  let close: () => void;

  const open = async () => {
    close = openNotificationStream(onChange);
    await vi.advanceTimersByTimeAsync(0);
  };
  const connectionCloses = () => {
    connection.onclose.mock.calls[0]?.[0]();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    connection.start.mockResolvedValue();
    connection.stop.mockResolvedValue();
    connection.invoke.mockResolvedValue();
  });

  afterEach(() => {
    close();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('connects again after a second, then at most every 30 seconds, and never gives up', async () => {
    await open();
    const [policy] = withAutomaticReconnect.mock.calls[0] as [RetryPolicy];
    const delay = (previousRetryCount: number) =>
      policy.nextRetryDelayInMilliseconds({ previousRetryCount });

    expect([0, 1, 2, 3, 4, 5, 500].map(delay)).toEqual([
      1000, 2000, 5000, 10000, 30000, 30000, 30000,
    ]);
  });

  it('sends the current token, and no request without one', async () => {
    await open();
    const [, options] = withUrl.mock.calls[0] as [
      string,
      { accessTokenFactory: () => Promise<string> },
    ];

    getValidToken.mockResolvedValueOnce('fresh');
    await expect(options.accessTokenFactory()).resolves.toBe('fresh');

    getValidToken.mockResolvedValueOnce(null);
    await expect(options.accessTokenFactory()).rejects.toThrow('Not signed in');
  });

  it('reports and acknowledges a notification', async () => {
    await open();
    connection.on.mock.calls[0]?.[1]({ deliveryId: 'd1' });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(connection.invoke).toHaveBeenCalledWith('Acknowledge', 'd1');
  });

  it('starts again after a failed first start, and reports a change', async () => {
    connection.start.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(connection.start).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(connection.start).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('starts again after the connection closed for good, and reports a change', async () => {
    await open();
    connectionCloses();
    expect(onChange).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(30_000);
    expect(connection.start).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('reports a change after connecting again', async () => {
    await open();
    connection.onreconnected.mock.calls[0]?.[0]();

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not start again when it is closed while waiting', async () => {
    await open();
    connectionCloses();
    close();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(connection.start).toHaveBeenCalledTimes(1);
  });

  it('stays closed once it was closed', async () => {
    await open();
    close();
    connectionCloses();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(connection.stop).toHaveBeenCalledTimes(1);
    expect(connection.start).toHaveBeenCalledTimes(1);
  });
});
