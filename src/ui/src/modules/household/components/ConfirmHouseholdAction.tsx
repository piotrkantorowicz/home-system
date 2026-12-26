import {
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@shared/components/ui';
import { useTranslation } from 'react-i18next';

import { useHouseholdMutation } from '../api/queries';
import { errorKey } from '../utils/errorKey';

import type { ReactNode } from 'react';

interface ConfirmHouseholdActionProps {
  title: string;
  description: string;
  action: Parameters<ReturnType<typeof useHouseholdMutation>['mutate']>[0];
  onClose: () => void;
  /** Runs once the change is saved, before the dialog closes. */
  onSuccess?: () => void;
  /** Shown under the description. */
  children?: ReactNode;
}

export function ConfirmHouseholdAction({
  title,
  description,
  action,
  onClose,
  onSuccess,
  children,
}: ConfirmHouseholdActionProps) {
  const { t } = useTranslation('household');
  const mutation = useHouseholdMutation();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        aria-describedby="confirm-description"
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription id="confirm-description">{description}</DialogDescription>
        {children}
        {mutation.isError && <Banner variant="error">{t(errorKey(mutation.error))}</Banner>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={mutation.isPending} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() => {
              // Not mutate's callback: leaving or deleting removes this dialog, which would drop it.
              mutation.mutateAsync(action).then(
                () => {
                  onSuccess?.();
                  onClose();
                },
                () => undefined, // shown through mutation.isError
              );
            }}
          >
            {t(mutation.isPending ? 'saving' : 'confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
