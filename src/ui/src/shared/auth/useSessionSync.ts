import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { hasAuthParams } from 'react-oidc-context';

import { setSessionLost } from './sessionLost';
import { userManager } from './userManager';

/**
 * Keeps this tab in step with the user store, which all tabs share: signing out (or in) anywhere
 * applies here, and cached data never outlives the person it was loaded for.
 */
export function useSessionSync(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const { authority, client_id } = userManager.settings;
    const userKey = `oidc.user:${authority}:${client_id}`;
    let subject: string | undefined;
    let signedOut = false;

    void userManager.getUser().then((user) => {
      subject ??= user?.profile.sub;
    });

    const onStorage = (event: StorageEvent) => {
      // key === null: the whole storage was cleared.
      if (event.key !== null && event.key !== userKey) return;
      // getUser(true) raises userLoaded, which also takes over a token another tab renewed.
      void userManager.getUser(true).then((user) => {
        if (!user) void userManager.removeUser();
      });
    };
    const onLoaded = (user: { profile: { sub: string } }) => {
      setSessionLost(false);
      // Someone signed in again after a sign-out, or a different person did: start clean.
      if (signedOut || (subject && subject !== user.profile.sub)) {
        // The code and state in a sign-in's address work once, so a reload there fails. That page
        // has just loaded: the cache is all it can hold of the previous person.
        if (hasAuthParams()) queryClient.clear();
        else window.location.reload();
      }
      signedOut = false;
      subject = user.profile.sub;
    };
    const onUnloaded = () => {
      signedOut = true;
      setSessionLost(false);
      queryClient.clear();
    };

    window.addEventListener('storage', onStorage);
    userManager.events.addUserLoaded(onLoaded);
    userManager.events.addUserUnloaded(onUnloaded);
    return () => {
      window.removeEventListener('storage', onStorage);
      userManager.events.removeUserLoaded(onLoaded);
      userManager.events.removeUserUnloaded(onUnloaded);
    };
  }, [queryClient]);
}
