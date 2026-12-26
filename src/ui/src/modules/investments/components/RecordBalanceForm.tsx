import { LoadError } from '@shared/components/LoadError';
import { Banner, Button, Field, Input } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useCheckInHistoryQueries, useSnapshotMutation } from '../api/queries';
import { EARLIEST_AS_OF, todayInWarsaw } from '../lib/dates';
import { normalizeAmount } from '../lib/money';

import type { Wallet } from '../types';

const NOTE_MAX = 200;

export interface RecordBalanceFormProps {
  wallet: Wallet;
}

/**
 * Record a wallet's balance for a date; the same date replaces what was there. An archived wallet
 * takes corrections only, so it saves just for a date that already has a balance.
 */
export function RecordBalanceForm({ wallet }: RecordBalanceFormProps) {
  const { t } = useTranslation('investments');
  const toast = useToast();
  const mutation = useSnapshotMutation();
  const today = todayInWarsaw();
  const [asOf, setAsOf] = useState(wallet.isArchived ? (wallet.latestAsOf ?? today) : today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);

  const dateOk = asOf >= EARLIEST_AS_OF && asOf <= today;
  const [onDate] = useCheckInHistoryQueries([wallet], asOf, () => wallet.isArchived && dateOk);
  const saved = onDate?.data?.some((s) => s.asOf === asOf);
  // An invalid date keeps the button, so that submitting names the problem.
  const blocked = wallet.isArchived && dateOk && saved !== true;
  const status = errorStatus(mutation.error);

  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = normalizeAmount(amount);
    setAmountError(normalized === null ? t('amount_invalid') : null);
    setDateError(dateOk ? null : t('date_invalid'));
    if (normalized === null || !dateOk || blocked) return;
    const entry = { asOf, amount: normalized, note: note.trim() || null };
    // Not `mutate` callbacks: they are skipped when the wallet turns out archived and this form is
    // replaced before the answer arrives.
    void mutation.mutateAsync({ kind: 'record', walletId: wallet.id, ...entry }).then(
      () => {
        toast.success(t('balance_saved'));
        setAmount('');
        setNote('');
      },
      (error: unknown) => {
        if (!wallet.isArchived && errorStatus(error) === 422) toast.error(t('balance_refused'));
      },
    );
  };

  return (
    <form className="space-y-4" noValidate onSubmit={handleSubmit} aria-labelledby="record-title">
      <h2 id="record-title" className="text-section font-semibold">
        {t('record_balance')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
        <Field id="balance-date" label={t('date')} error={dateError ?? undefined}>
          <Input
            id="balance-date"
            type="date"
            min={EARLIEST_AS_OF}
            max={today}
            value={asOf}
            aria-invalid={dateError !== null}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setAsOf(e.target.value);
              // Only an old error: resetting a save in flight would offer Save again.
              if (mutation.isError) mutation.reset();
            }}
          />
        </Field>
        <Field
          id="balance-amount"
          label={t('balance_in', { currency: wallet.currency })}
          error={amountError ?? undefined}
        >
          <Input
            id="balance-amount"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            aria-invalid={amountError !== null}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setAmount(e.target.value);
            }}
          />
        </Field>
      </div>
      <Field id="balance-note" label={t('note_optional')}>
        <Input
          id="balance-note"
          maxLength={NOTE_MAX}
          value={note}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            setNote(e.target.value);
          }}
        />
      </Field>
      <p className="text-muted-foreground text-meta" aria-live="polite">
        {!wallet.isArchived
          ? t('same_date_hint')
          : saved === true
            ? t('archived_balance_hint')
            : saved === false
              ? t('archived_no_balance')
              : onDate?.isFetching
                ? t('archived_checking')
                : ''}
      </p>
      {wallet.isArchived && dateOk && onDate && (
        <LoadError queries={[onDate]} title={t('archived_check_error')} />
      )}
      {mutation.isError && (
        <Banner variant="error">
          {t(
            status === 422
              ? 'balance_refused'
              : status === 403 || status === 404
                ? 'wallet_unavailable'
                : 'balance_save_error',
          )}
        </Banner>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={mutation.isPending || blocked}>
          {mutation.isPending ? t('saving') : t('save_balance')}
        </Button>
      </div>
    </form>
  );
}
