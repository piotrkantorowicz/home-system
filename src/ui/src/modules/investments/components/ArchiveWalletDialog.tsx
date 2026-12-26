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
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useWalletMutation } from '../api/queries';

import type { Wallet } from '../types';

export interface ArchiveWalletDialogProps {
  /** The wallet the question was opened for. */
  wallet: Wallet;
  onClose: () => void;
  /** Called before `onClose` when the wallet was archived. */
  onArchived?: () => void;
  /** Lets the caller place the focus when what opened the dialog is gone. */
  onCloseAutoFocus?: (event: Event) => void;
}

/** Asks before archiving, and stays open with its error when the server says no. */
export function ArchiveWalletDialog({
  wallet,
  onClose,
  onArchived,
  onCloseAutoFocus,
}: ArchiveWalletDialogProps) {
  const { t } = useTranslation('investments');
  const toast = useToast();
  const mutation = useWalletMutation();
  const status = errorStatus(mutation.error);
  // No access any more: asking again cannot work.
  const unavailable = status === 403 || status === 404;

  const handleConfirm = () => {
    void mutation.mutateAsync({ kind: 'archive', id: wallet.id }).then(
      () => {
        toast.success(t('wallet_archived'));
        onArchived?.();
        onClose();
      },
      // The dialog shows `mutation.error`.
      () => undefined,
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent
        aria-describedby="archive-description"
        {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
      >
        <DialogHeader>
          <DialogTitle>{t('archive_confirm_title', { name: wallet.name })}</DialogTitle>
          <DialogDescription id="archive-description">
            {t('archive_confirm_body')}
          </DialogDescription>
        </DialogHeader>
        {mutation.isError && (
          <Banner variant="error">{t(unavailable ? 'wallet_unavailable' : 'archive_error')}</Banner>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={mutation.isPending} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={mutation.isPending || unavailable} onClick={handleConfirm}>
            {t(mutation.isPending ? 'saving' : 'archive')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
