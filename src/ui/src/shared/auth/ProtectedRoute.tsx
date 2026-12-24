import { Banner, Button } from '@shared/components/ui';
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

  // With a session on screen, nothing below may take the page away while the user is still there.
  const signedIn = hadSession && !!auth.user;
  // Renewal errors are SessionLostDialog's business; anything else has to be seen.
  const failure =
    hadSession && auth.error && auth.error.source !== 'renewSilent' ? (
      <Banner variant="error" title={t('common.session.action_failed')}>
        {auth.error.message}
      </Banner>
    ) : null;

  if (auth.isLoading && !signedIn) {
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
          {failure ? <div className="mb-4 max-w-md text-left">{failure}</div> : null}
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

  if (!auth.isAuthenticated && !signedIn) {
    return fallback ?? <div>Redirecting to login...</div>;
  }

  return (
    <>
      {children}
      {failure ? (
        <div className="bg-card fixed inset-x-4 top-4 z-50 mx-auto max-w-md rounded-lg shadow-lg">
          {failure}
        </div>
      ) : null}
      <SessionLostDialog />
    </>
  );
}
