import {
  Banner,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useContributionMutation } from '../api/queries';
import { EARLIEST_AS_OF, todayInWarsaw } from '../lib/dates';
import { amountErrorKey, normalizeAmount, toMinor } from '../lib/money';
import { CONTRIBUTION_DIRECTIONS } from '../types';

import type { Contribution, ContributionDirection, Wallet } from '../types';

const NOTE_MAX = 200;

export interface EditContributionDialogProps {
  wallet: Wallet;
  /** The entry as it was when the dialog opened; its version goes with these values. */
  entry: Contribution;
  onClose: () => void;
  /** Takes the focus when the row that opened the dialog is gone by then. */
  fallbackFocus: React.RefObject<HTMLElement | null>;
}

/** Corrects the date, direction, amount and note of one deposit or withdrawal. */
export function EditContributionDialog({
  wallet,
  entry,
  onClose,
  fallbackFocus,
}: EditContributionDialogProps) {
  const { t } = useTranslation('investments');
  const { amountInput } = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useContributionMutation();
  // A refetch behind the form must not swap the version under the values on screen.
  const [shown] = useState(entry);
  const [date, setDate] = useState(shown.date);
  const [direction, setDirection] = useState(shown.direction as ContributionDirection);
  const [amount, setAmount] = useState(() => amountInput(shown.amount));
  const [note, setNote] = useState(shown.note ?? '');
  const entered = JSON.stringify([date, direction, amount, note]);
  const [initial] = useState(entered);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const today = todayInWarsaw();
  const status = errorStatus(mutation.error);
  // The version on screen is used up: saving it again cannot work.
  const overtaken = status === 409;

  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { currency } = wallet;
    const normalized = normalizeAmount(amount, currency);
    const amountOk = normalized !== null && toMinor(normalized) > 0;
    const dateOk = date >= EARLIEST_AS_OF && date <= today;
    setAmountError(
      amountOk
        ? null
        : t(amountErrorKey(amount, currency, 'contribution_amount_invalid'), { currency }),
    );
    setDateError(dateOk ? null : t('date_invalid'));
    if (normalized === null || !amountOk || !dateOk) return;
    mutation.mutate(
      {
        kind: 'update',
        walletId: wallet.id,
        contributionId: shown.id,
        date,
        direction,
        amount: normalized,
        note: note.trim(),
        version: Number(shown.version),
      },
      {
        onSuccess: () => {
          toast.success(t('contribution_saved'));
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
      <DialogContent aria-describedby={undefined} fallbackFocus={fallbackFocus}>
        <DialogHeader>
          <DialogTitle>{t('edit_contribution_title')}</DialogTitle>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="edit-contribution-date" label={t('date')} error={dateError ?? undefined}>
              <Input
                id="edit-contribution-date"
                type="date"
                min={EARLIEST_AS_OF}
                max={today}
                value={date}
                aria-invalid={dateError !== null}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setDate(e.target.value);
                }}
              />
            </Field>
            <Field id="edit-contribution-direction" label={t('direction')}>
              <Select
                id="edit-contribution-direction"
                value={direction}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                  setDirection(e.target.value as ContributionDirection);
                }}
              >
                {CONTRIBUTION_DIRECTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`direction_${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field
            id="edit-contribution-amount"
            label={t('amount_in', { currency: wallet.currency })}
            error={amountError ?? undefined}
          >
            <Input
              id="edit-contribution-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              aria-invalid={amountError !== null}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setAmount(e.target.value);
              }}
            />
          </Field>
          <Field id="edit-contribution-note" label={t('note_optional')}>
            <Input
              id="edit-contribution-note"
              maxLength={NOTE_MAX}
              value={note}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNote(e.target.value);
              }}
            />
          </Field>
          {mutation.isError && (
            <Banner variant="error">
              {overtaken
                ? t('entry_changed')
                : status === 404
                  ? t('entry_gone')
                  : status === 403
                    ? t('wallet_unavailable')
                    : status === 422
                      ? t('entry_refused')
                      : saveErrorText(mutation.error, t('contribution_save_error'))}
            </Banner>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={mutation.isPending}>
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={mutation.isPending || overtaken}>
              {mutation.isPending ? t('saving') : t('save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
