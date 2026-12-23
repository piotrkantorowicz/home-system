import { Button } from '@shared/components/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from 'react-oidc-context';

import { SessionLostDialog } from './SessionLostDialog';
import { saveReturnUrl } from './returnUrl';

import type { ReactNode } from 'react';

interface ProtectedRouteProps {
  children: ReactNode;
  fallback?: ReactNode;
}

export function ProtectedRoute({ children, fallback }: ProtectedRouteProps) {
  const auth = useAuth();
  const { t } = useTranslation();
  const [hadSession, setHadSession] = useState(false);
  if (auth.isAuthenticated && !hadSession) setHadSession(true);

  useEffect(() => {
    // A sign-out after this tab was signed in waits for a click: every tab redirecting at once
    // would race, and would drag the user to the login page they just chose to leave.
    if (!hadSession && !auth.isLoading && !auth.isAuthenticated && !auth.activeNavigator) {
      saveReturnUrl();
      void auth.signinRedirect();
    }
  }, [auth, hadSession]);

  if (auth.isLoading) {
    return (
      fallback ?? (
        <div className="flex min-h-screen items-center justify-center">
          <div className="text-center">
            <div className="mb-4 inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-current border-r-transparent motion-reduce:animate-[spin_1.5s_linear_infinite]" />
            <p className="text-muted-foreground">Loading...</p>
          </div>
        </div>
      )
    );
  }

  // After a session, a failed renewal must not take the page, and what is typed into it, away.
  // A really lost session is SessionLostDialog's job.
  if (auth.error && !hadSession) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <div className="text-center">
          <h1 className="text-destructive mb-2 text-2xl font-bold">Authentication Error</h1>
          <p className="text-muted-foreground">{auth.error.message}</p>
        </div>
      </div>
    );
  }

  // No user at all means signed out. An expired one is still a session to renew.
  if (hadSession && !auth.user && !auth.activeNavigator) {
    return (
      <div className="flex min-h-screen items-center justify-center p-8">
        <div className="text-center">
          <h1 className="mb-4 text-2xl font-bold">{t('common.session.signed_out')}</h1>
          <Button
            onClick={() => {
              saveReturnUrl();
              void auth.signinRedirect();
            }}
          >
            {t('common.session.sign_in')}
          </Button>
        </div>
      </div>
    );
  }

  if (!auth.isAuthenticated && !(hadSession && auth.user)) {
    return fallback ?? <div>Redirecting to login...</div>;
  }

  return (
    <>
      {children}
      <SessionLostDialog />
    </>
  );
}
