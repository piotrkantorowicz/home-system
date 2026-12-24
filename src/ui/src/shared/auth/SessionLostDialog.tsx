import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useInRouterContext, useLocation } from 'react-router-dom';

import { dismissSessionLost, reopenSessionLost, useSessionLost } from './sessionLost';
import { userManager } from './userManager';

/** Someone who only reads gets the closed dialog back on the next page. Polling never does. */
function ReopenOnNavigation() {
  const { pathname } = useLocation();
  useEffect(() => {
    reopenSessionLost();
  }, [pathname]);
  return null;
}

/**
 * Shown over the page when the session is lost. Signing in happens in a popup, so the page, and
 * whatever is typed into it, stays. A Radix dialog stacks above an open form dialog without
 * closing it.
 */
export function SessionLostDialog() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const lost = useSessionLost();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const inRouter = useInRouterContext();

  async function signIn() {
    setFailed(false);
    setPending(true);
    try {
      // Not auth.signinPopup: its failure sets auth.error, which replaces the whole app.
      // Without popupAbortOnClose a closed popup leaves the promise pending for good.
      await userManager.signinPopup({ popupAbortOnClose: true });
      // Everything, not only queries in error: a failed refetch keeps its query successful.
      await queryClient.invalidateQueries();
    } catch (error) {
      console.warn('[auth] popup sign-in failed:', error);
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {inRouter ? <ReopenOnNavigation /> : null}
      <Dialog
        open={lost}
        onOpenChange={(open) => {
          if (!open) dismissSessionLost();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('common.session.lost_title')}</DialogTitle>
            <DialogDescription>{t('common.session.lost_body')}</DialogDescription>
          </DialogHeader>
          {failed ? (
            <p role="alert" className="text-destructive text-body">
              {t('common.session.popup_failed')}
            </p>
          ) : null}
          <DialogFooter>
            <Button disabled={pending} onClick={() => void signIn()}>
              {t('common.session.sign_in')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
