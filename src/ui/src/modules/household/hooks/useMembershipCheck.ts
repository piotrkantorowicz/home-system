import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from 'react-oidc-context';

import { householdQueryKeys } from '../api/queryKeys';

/**
 * Reloads the household when any request is refused (403) or finds nothing (404). Another owner
 * may have removed this person while the app was open, and no module can tell that on its own.
 */
export function useMembershipCheck(isMember: boolean) {
  const client = useQueryClient();
  const subject = useAuth().user?.profile.sub;

  useEffect(() => {
    if (!isMember) return;
    const me = householdQueryKeys.me(subject);
    const check = (error: unknown) => {
      if (!isRefusal(error)) return;
      void client.invalidateQueries({ queryKey: me }, { cancelRefetch: false });
    };
    const stopQueries = client.getQueryCache().subscribe((event) => {
      // The household query itself is the check, so its own failure starts no other one.
      if (event.type !== 'updated' || event.action.type !== 'error') return;
      const [scope, name] = event.query.queryKey as readonly unknown[];
      if (scope === me[0] && name === me[1]) return;
      check(event.action.error);
    });
    const stopMutations = client.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') check(event.action.error);
    });
    return () => {
      stopQueries();
      stopMutations();
    };
  }, [client, subject, isMember]);
}

function isRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) return false;
  return error.status === 403 || error.status === 404;
}
