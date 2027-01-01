import { HubConnectionBuilder, LogLevel, type HubConnection } from '@microsoft/signalr';
import { getValidToken } from '@shared/api/tokenInterceptor';

const baseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  (import.meta.env.DEV ? 'http://localhost:5050' : '');

export interface NotificationPayload {
  deliveryId: string;
  notificationId: string;
  type: string;
  title: string;
  body: string;
  createdAt: string;
}

const HUB_METHOD = 'notification';
const ACK_METHOD = 'Acknowledge';

const RETRY_DELAYS_MS = [0, 2000, 5000, 10000];
const LONGEST_RETRY_DELAY_MS = 30_000;

async function currentToken(): Promise<string> {
  const token = await getValidToken();
  // Without a token the server would refuse anyway. This attempt fails and the next one asks again.
  if (!token) throw new Error('Not signed in');
  return token;
}

function build(): HubConnection {
  const c = new HubConnectionBuilder()
    .withUrl(`${baseUrl}/hubs/notifications`, {
      accessTokenFactory: currentToken,
    })
    // The server ends the connection whenever its token expires, so reconnecting is routine and never stops.
    .withAutomaticReconnect({
      nextRetryDelayInMilliseconds: ({ previousRetryCount }) =>
        RETRY_DELAYS_MS[previousRetryCount] ?? LONGEST_RETRY_DELAY_MS,
    })
    .configureLogging(import.meta.env.DEV ? LogLevel.Information : LogLevel.Warning)
    .build();

  c.serverTimeoutInMilliseconds = 60_000;
  c.keepAliveIntervalInMilliseconds = 10_000;

  return c;
}

/**
 * Keeps a connection open until the returned function is called.
 * `onChange` runs for every notification, and after a gap in which one may have gone to another tab or device.
 */
export function openNotificationStream(onChange: () => void): () => void {
  const connection = build();
  let closed = false;
  let startedBefore = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const start = async (): Promise<void> => {
    try {
      await connection.start();
    } catch (err) {
      if (closed) return;
      console.error('[notifications] hub start failed', err);
      startLater();
      return;
    }
    if (startedBefore) onChange();
    startedBefore = true;
  };
  // SignalR does not retry a failed first start, nor a close for which the server does not allow it.
  const startLater = (): void => {
    if (!closed) timer = setTimeout(() => void start(), LONGEST_RETRY_DELAY_MS);
  };

  connection.on(HUB_METHOD, (payload: NotificationPayload) => {
    onChange();
    connection.invoke(ACK_METHOD, payload.deliveryId).catch((err: unknown) => {
      console.error('[notifications] ACK failed', err);
    });
  });
  connection.onreconnected(onChange);
  connection.onclose(startLater);
  void start();

  return () => {
    closed = true;
    clearTimeout(timer);
    void connection.stop();
  };
}
