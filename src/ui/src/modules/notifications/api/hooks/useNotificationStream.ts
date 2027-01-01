import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { openNotificationStream } from '../notificationStream';
import { notificationsQueryKeys } from '../queryKeys';

export function useNotificationStream(enabled: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;

    return openNotificationStream(() => {
      // Single invalidation: 'notifications' prefix matches both the list and
      // unreadCount query keys — TanStack treats the array prefix-style.
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKeys.notifications.all() });
    });
  }, [enabled, queryClient]);
}
