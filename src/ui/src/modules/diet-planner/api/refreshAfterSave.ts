import { onlineManager, type QueryClient, type QueryKey } from '@tanstack/react-query';

/**
 * Refreshes the lists that a save changed; the save stays pending until they are loaded. Offline
 * there is nothing to wait for: they refetch by themselves on reconnect. A connection lost while
 * they load is noticed only after their retries, which take some seconds. Every save of this module
 * has `networkMode: 'always'`: paused, it would be sent later without the person asking.
 */
export async function refreshAfterSave(client: QueryClient, queryKeys: readonly QueryKey[]) {
  const refreshed = Promise.all(
    queryKeys.map((queryKey) => client.invalidateQueries({ queryKey })),
  );
  if (onlineManager.isOnline()) await refreshed;
}
