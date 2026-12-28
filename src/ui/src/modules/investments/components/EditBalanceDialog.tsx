import {
  Banner,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useSnapshotMutation } from '../api/queries';
import { amountErrorKey, normalizeAmount } from '../lib/money';

import type { Wallet } from '../types';

const NOTE_MAX = 200;

export interface EditBalanceDialogProps {
  wallet: Wallet;
  /** The saved balance; the form starts from it and is not refreshed behind the person. */
  balance: { asOf: string; amount: string; note: string | null };
  onClose: () => void;
  /** Takes the focus when the row that opened the dialog is gone by then. */
  fallbackFocus: React.RefObject<HTMLElement | null>;
}

/** Corrects the amount and note of the balance saved for one date. */
export function EditBalanceDialog({
  wallet,
  balance,
  onClose,
  fallbackFocus,
}: EditBalanceDialogProps) {
  const { t } = useTranslation('investments');
  const { amountInput, date: formatDate } = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useSnapshotMutation();
  const [amount, setAmount] = useState(() => amountInput(balance.amount));
  const [note, setNote] = useState(balance.note ?? '');
  const entered = JSON.stringify([amount, note]);
  const [initial] = useState(entered);
  const [amountError, setAmountError] = useState<string | null>(null);
  const status = errorStatus(mutation.error);

  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { currency } = wallet;
    const normalized = normalizeAmount(amount, currency);
    setAmountError(
      normalized === null
        ? t(amountErrorKey(amount, currency, 'amount_invalid'), { currency })
        : null,
    );
    if (normalized === null) return;
    mutation.mutate(
      {
        kind: 'correct',
        walletId: wallet.id,
        asOf: balance.asOf,
        amount: normalized,
        // Always what is on screen (`""` clears it): a balance deleted meanwhile is recorded again,
        // and leaving the note out would record it without one.
        note: note.trim(),
      },
      {
        onSuccess: () => {
          toast.success(t('balance_saved'));
          onClose();
        },
      },
    );
  };

  return (
    <Dialog
      open
      unsaved={entered !== initial && !mutation.isPending}
      onOpenChange={(open) => {
        // A save that is on its way closes the dialog itself.
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent aria-describedby="edit-balance-description" fallbackFocus={fallbackFocus}>
        <DialogHeader>
          <DialogTitle>{t('edit_balance', { date: formatDate(balance.asOf) })}</DialogTitle>
          <DialogDescription id="edit-balance-description">
            {t('edit_balance_description')}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={handleSubmit}>
          <Field
            id="edit-balance-amount"
            label={t('balance_in', { currency: wallet.currency })}
            error={amountError ?? undefined}
          >
            <Input
              id="edit-balance-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              aria-invalid={amountError !== null}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setAmount(e.target.value);
              }}
            />
          </Field>
          <Field id="edit-balance-note" label={t('note_optional')}>
            <Input
              id="edit-balance-note"
              maxLength={NOTE_MAX}
              value={note}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNote(e.target.value);
              }}
            />
          </Field>
          {mutation.isError && (
            <Banner variant="error">
              {status === 422
                ? t('balance_refused')
                : status === 403 || status === 404
                  ? t('wallet_unavailable')
                  : saveErrorText(mutation.error, t('balance_save_error'))}
            </Banner>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={mutation.isPending}>
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? t('saving') : t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
