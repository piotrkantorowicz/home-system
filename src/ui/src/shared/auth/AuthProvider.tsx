import { useEffect } from 'react';
import { AuthProvider as OidcAuthProvider } from 'react-oidc-context';

import { setSessionLost } from './sessionLost';
import { useSessionSync } from './useSessionSync';
import { isRefusal, userManager } from './userManager';

import type { ReactNode } from 'react';

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const onSigninCallback = () => {
    // Remove the code and state from the URL after successful login
    window.history.replaceState({}, document.title, window.location.pathname);
  };

  useSessionSync();

  // Listen for silent renew errors on the shared UserManager
  useEffect(() => {
    const handleSilentRenewError = (error: Error) => {
      console.warn('Silent token renewal failed:', error.message);
      // Only a refusal by Authentik means the session is over. Anything else (offline, timeout)
      // may pass; if it does not, the next API call that gets a 401 opens SessionLostDialog.
      if (isRefusal(error)) {
        setSessionLost(true);
      }
    };

    userManager.events.addSilentRenewError(handleSilentRenewError);
    return () => {
      userManager.events.removeSilentRenewError(handleSilentRenewError);
    };
  }, []);

  return (
    <OidcAuthProvider userManager={userManager} onSigninCallback={onSigninCallback}>
      {children}
    </OidcAuthProvider>
  );
}
