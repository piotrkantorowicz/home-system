import { LoadError } from '@shared/components/LoadError';
import { Banner, Button, DateInput, Field, Input } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { focusHeadingWhenGone } from '@shared/lib/focusHeadingWhenGone';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useCheckInHistoryQueries, useSnapshotMutation } from '../api/queries';
import { EARLIEST_AS_OF, todayInWarsaw } from '../lib/dates';
import { amountErrorKey, normalizeAmount } from '../lib/money';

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
  const [datePicked, setDatePicked] = useState(false);
  const [wasArchived, setWasArchived] = useState(wallet.isArchived);
  // The submission whose error a restore made out of date.
  const [outdated, setOutdated] = useState<number>();
  // Archiving keeps what was typed, date included. After a restore an untouched form goes back to today.
  if (wasArchived !== wallet.isArchived) {
    setWasArchived(wallet.isArchived);
    if (!wallet.isArchived) {
      // A save still in flight keeps its say.
      if (mutation.isError) setOutdated(mutation.submittedAt);
      if (!datePicked && amount === '' && note === '') setAsOf(today);
    }
  }
  const nothingToCorrect = wallet.isArchived && wallet.latestAsOf === null;

  const dateOk = asOf >= EARLIEST_AS_OF && asOf <= today;
  const [onDate] = useCheckInHistoryQueries(
    [wallet],
    asOf,
    () => wallet.isArchived && !nothingToCorrect && dateOk,
  );
  // After a failed refetch the query client keeps the old data, which no longer counts. A refetch in
  // flight does not take back an answer this form has had, or Save would flicker.
  const current =
    onDate !== undefined &&
    onDate.isFetchedAfterMount &&
    onDate.errorUpdatedAt <= onDate.dataUpdatedAt;
  const saved = current ? onDate.data?.some((s) => s.asOf === asOf) : undefined;
  // `LoadError` covers a query in error; this is the one the client has put back to success.
  const stale =
    onDate?.data !== undefined && !onDate.isError && onDate.errorUpdatedAt > onDate.dataUpdatedAt;
  // An invalid date keeps the button, so that submitting names the problem.
  const blocked = wallet.isArchived && dateOk && saved !== true;
  const status = errorStatus(mutation.error);

  useUnsavedInput((amount !== '' || note !== '') && !mutation.isPending);
  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { currency } = wallet;
    const normalized = normalizeAmount(amount, currency);
    setAmountError(
      normalized === null
        ? t(amountErrorKey(amount, currency, 'amount_invalid'), { currency })
        : null,
    );
    setDateError(dateOk ? null : t('date_invalid'));
    if (normalized === null || !dateOk || blocked) return;
    const entry = { asOf, amount: normalized, note: note.trim() || null };
    mutation.mutate(
      { kind: 'record', walletId: wallet.id, ...entry },
      {
        onSuccess: () => {
          toast.success(t('balance_saved'));
          setAmount('');
          setNote('');
        },
      },
    );
  };

  const failure = mutation.isError && mutation.submittedAt !== outdated && (
    <Banner variant="error">
      {t(
        status === 422
          ? 'balance_refused'
          : status === 403 || status === 404
            ? 'wallet_unavailable'
            : 'balance_save_error',
      )}
    </Banner>
  );

  // Archived in the meantime with no balance at all: only the answer to the last save is left.
  if (nothingToCorrect) return failure;

  return (
    <form className="space-y-4" noValidate onSubmit={handleSubmit} aria-labelledby="record-title">
      <h2 id="record-title" className="text-section font-semibold">
        {t('record_balance')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
        <Field id="balance-date" label={t('date')} error={dateError ?? undefined}>
          <DateInput
            id="balance-date"
            calendarFor={`${t('date')}, ${t('record_balance')}`}
            min={EARLIEST_AS_OF}
            max={today}
            value={asOf}
            aria-invalid={dateError !== null}
            onChange={(day) => {
              setAsOf(day);
              setDatePicked(true);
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
      {wallet.isArchived && dateOk && stale && (
        <Banner
          variant="error"
          onRetry={() => {
            void onDate.refetch();
          }}
          retryLabel={t('retry')}
          retryBusy={onDate.isFetching}
          retryRef={focusHeadingWhenGone}
        >
          {t('archived_check_error')}
        </Banner>
      )}
      {failure}
      <div className="flex justify-end">
        <Button type="submit" disabled={mutation.isPending || blocked}>
          {mutation.isPending ? t('saving') : t('save_balance')}
        </Button>
      </div>
    </form>
  );
}
