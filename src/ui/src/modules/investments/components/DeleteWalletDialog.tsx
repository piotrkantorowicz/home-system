import {
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { forgetUnsavedInput } from '@shared/lib/leaveGuard';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { errorStatus } from '../api/client';
import { useForgetWallet, useWalletMutation } from '../api/queries';

import type { Wallet } from '../types';

export interface DeleteWalletDialogProps {
  /** The wallet the question was opened for. */
  wallet: Wallet;
  onClose: () => void;
}

/** The page's button goes with the wallet, so the focus moves to the content of the page. */
const pageContent = {
  get current() {
    return document.querySelector<HTMLElement>('main');
  },
};

/** Asks before deleting an empty wallet, then leaves for the list of wallets. */
export function DeleteWalletDialog({ wallet, onClose }: DeleteWalletDialogProps) {
  const { t } = useTranslation('investments');
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const navigate = useNavigate();
  const mutation = useWalletMutation();
  const forgetWallet = useForgetWallet();
  const deleted = useRef(false);
  const open = useRef(true);
  const status = errorStatus(mutation.error);
  // Once deleted, the dialog only waits for the list to take its place.
  const busy = mutation.isPending || mutation.isSuccess;

  // Forgotten only once the wallet's page is gone: a query it still reads would be asked for again.
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      if (deleted.current)
        queueMicrotask(() => {
          forgetWallet(wallet.id);
        });
    };
  }, [forgetWallet, wallet.id]);

  const handleConfirm = () => {
    void mutation.mutateAsync({ kind: 'delete', id: wallet.id }).then(
      (answer) => {
        if (answer === null) toast.info(t('wallet_gone'));
        else toast.success(t('wallet_deleted'));
        // The person has left in the meantime: they stay where they went.
        if (!open.current) {
          forgetWallet(wallet.id);
          return;
        }
        deleted.current = true;
        // What was typed for the wallet went with it: there is nothing left to keep editing.
        forgetUnsavedInput();
        // Leaving takes the dialog with it, in one step with the page whose queries go next.
        void navigate('/investments', { replace: true });
      },
      // The dialog shows `mutation.error`.
      () => undefined,
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent aria-describedby="delete-wallet-description" fallbackFocus={pageContent}>
        <DialogHeader>
          <DialogTitle>{t('delete_wallet_confirm_title', { name: wallet.name })}</DialogTitle>
          <DialogDescription id="delete-wallet-description">
            {t('delete_wallet_confirm_body')}
          </DialogDescription>
        </DialogHeader>
        {mutation.isError && (
          <Banner variant="error">
            {status === 409 || status === 422
              ? t('delete_wallet_refused')
              : status === 403
                ? t('wallet_unavailable')
                : saveErrorText(mutation.error, t('delete_wallet_error'))}
          </Banner>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="destructive"
            // Something is recorded now, or the right is gone: asking again cannot work.
            disabled={busy || status === 403 || status === 422}
            onClick={handleConfirm}
          >
            {t(busy ? 'saving' : 'delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
