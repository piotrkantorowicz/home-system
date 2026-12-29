import {
  Banner,
  Button,
  DateInput,
  Field,
  Input,
  PageContainer,
  PageHeader,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { forgetUnsavedInput } from '@shared/lib/leaveGuard';
import { cn } from '@shared/lib/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { errorStatus } from '../api/client';
import {
  checkInErrors,
  isCurrent,
  useCheckInHistoryQueries,
  useCheckInMutation,
  useWalletsQuery,
} from '../api/queries';
import { EARLIEST_AS_OF, todayInWarsaw } from '../lib/dates';
import { amountErrorKey, change, normalizeAmount } from '../lib/money';

import type { Wallet } from '../types';

const NOTE_MAX = 200;

/** One screen to record this month's balance for any subset of wallets, in one request. */
export default function CheckInPage() {
  const { t } = useTranslation('investments');
  const saveErrorText = useSaveErrorText();
  const { money, date: formatDate } = useFormat();
  const toast = useToast();
  const navigate = useNavigate();
  // Refetched on open: a partner may have recorded a balance since the list was cached.
  const wallets = useWalletsQuery({ refetchOnMount: 'always' });
  const mutation = useCheckInMutation();
  const today = todayInWarsaw();
  const [asOf, setAsOf] = useState(today);
  // A date that is half typed is not one yet. The error waits for the end of it.
  const [typingDate, setTypingDate] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  // The last whole date: its notes stay in view while the date is typed again.
  const [noteDate, setNoteDate] = useState(today);
  // By date, as a note belongs to one date's balance, and then by wallet. Only notes the user
  // touched; the others are sent as null, which keeps the saved one.
  const [notesByDate, setNotesByDate] = useState<Record<string, Record<string, string>>>({});
  const notes = notesByDate[noteDate] ?? {};
  useUnsavedInput(
    [amounts, ...Object.values(notesByDate)]
      .flatMap((texts) => Object.values(texts))
      .some((text) => text.trim() !== '') && !mutation.isPending,
  );

  const active = (wallets.data ?? []).filter((w) => !w.isArchived);
  const dateInvalid = asOf < EARLIEST_AS_OF || asOf > today;
  const showDateError = dateInvalid && !typingDate;
  // Certain only from a current wallet list.
  const nothingToReplace = (wallet: Wallet) =>
    isCurrent(wallets) && (wallet.latestAsOf === null || wallet.latestAsOf < asOf);
  const histories = useCheckInHistoryQueries(
    active,
    asOf,
    (wallet) => !dateInvalid && !nothingToReplace(wallet),
  );
  const rows = active.map((wallet, index) => {
    const history = histories[index];
    const around = history?.data;
    const existing = around?.find((s) => s.asOf === asOf);
    // The balance to compare with: the last one before the chosen date.
    const certain = nothingToReplace(wallet);
    const previous = certain
      ? { amount: wallet.latestBalance, asOf: wallet.latestAsOf }
      : around?.find((s) => s.asOf < asOf);
    const known = certain || around !== undefined;
    // Saving must not replace a balance the user was never shown.
    const checked = certain || (history !== undefined && isCurrent(history));
    const text = amounts[wallet.id]?.trim() ?? '';
    const normalized = text === '' ? null : normalizeAmount(text, wallet.currency);
    const invalid = text !== '' && normalized === null;
    // A failed or paused fetch does not finish on its own, so the row offers to try again.
    const retry =
      !certain &&
      history !== undefined &&
      !isCurrent(history) &&
      history.fetchStatus !== 'fetching' &&
      (history.fetchStatus === 'paused' || history.errorUpdatedAt > 0)
        ? () => {
            void history.refetch();
          }
        : undefined;
    return { wallet, text, normalized, invalid, existing, previous, known, checked, retry };
  });
  const filled = rows.filter((r) => r.normalized !== null);
  const anyInvalid = rows.some((r) => r.invalid);
  const unchecked = filled.some((r) => !r.checked);

  const handleSubmit = (event: React.SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (filled.length === 0 || anyInvalid || dateInvalid || unchecked) return;
    mutation.mutate(
      {
        asOf,
        entries: filled.map((r) => ({
          walletId: r.wallet.id,
          amount: r.normalized ?? '',
          note: notes[r.wallet.id]?.trim() ?? null,
        })),
      },
      {
        onSuccess: () => {
          toast.success(t('check_in_saved', { count: filled.length }));
          forgetUnsavedInput();
          void navigate('/investments');
        },
      },
    );
  };

  const rejected = errorStatus(mutation.error) === 422 ? checkInErrors(mutation.error) : null;

  // The refetch after a rejected save drops a wallet archived in the meantime, so no row is marked.
  const archivedMeanwhile = (wallets.data ?? [])
    .filter((w) => w.isArchived && rejected?.[w.id] !== undefined)
    .map((w) => w.name);

  return (
    <PageContainer width="narrow">
      <PageHeader
        title={t('check_in_title')}
        subtitle={t('check_in_subtitle')}
        breadcrumb={[
          { label: t('net_worth'), href: '/investments' },
          { label: t('check_in_title') },
        ]}
      />
      <form className="space-y-6" noValidate onSubmit={handleSubmit}>
        <Field
          id="check-in-date"
          label={t('date')}
          error={showDateError ? t('date_invalid') : undefined}
        >
          <DateInput
            id="check-in-date"
            min={EARLIEST_AS_OF}
            max={today}
            value={asOf}
            aria-invalid={showDateError}
            className="w-44"
            // Also heard for text that leaves the date the same, where `onChange` is not called.
            onInput={() => {
              setTypingDate(true);
            }}
            onChange={(day) => {
              setAsOf(day);
              setTypingDate(true);
              if (day !== '') setNoteDate(day);
            }}
            onBlur={() => {
              setTypingDate(false);
            }}
            // With a wrong date Save is disabled, so Enter would do nothing and not say why.
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') setTypingDate(false);
            }}
          />
        </Field>
        {wallets.isPending && <p role="status">{t('loading')}</p>}
        {wallets.isError && <Banner variant="error">{t('load_error')}</Banner>}
        {wallets.isSuccess && active.length === 0 && (
          <p className="text-muted-foreground">{t('check_in_no_wallets')}</p>
        )}
        <ul className="space-y-2">
          {rows.map((row) => {
            const { wallet, normalized, invalid, existing, previous, known, checked, retry } = row;
            const format = (amount: string) => money(amount, { currency: wallet.currency });
            return (
              <CheckInRow
                key={wallet.id}
                wallet={wallet}
                // As typed: trimmed, a space between thousands would vanish as it is entered.
                value={amounts[wallet.id] ?? ''}
                invalid={invalid}
                serverError={rejected?.[wallet.id]?.[0]}
                delta={
                  normalized !== null && previous?.amount !== null && previous?.amount !== undefined
                    ? change(normalized, previous.amount)
                    : null
                }
                lastLabel={
                  previous?.amount !== null && previous?.amount !== undefined && previous.asOf
                    ? t('last_balance', {
                        amount: format(previous.amount),
                        date: formatDate(previous.asOf),
                      })
                    : known
                      ? // With a balance on or after the date, "no balance yet" would be untrue.
                        t(
                          existing || wallet.latestAsOf !== null
                            ? 'no_earlier_balance'
                            : 'no_balance_yet',
                        )
                      : ''
                }
                replaces={
                  existing
                    ? t('check_in_replaces', {
                        amount: format(existing.amount),
                        date: formatDate(existing.asOf),
                      })
                    : undefined
                }
                onRetry={retry}
                note={notes[wallet.id] ?? existing?.note ?? ''}
                // A saved note that is not shown must not be typed over: without a date, or before the
                // balances of the date are read; older ones may lack it. A note already typed stays open.
                noteReadOnly={asOf === '' || (!checked && notes[wallet.id] === undefined)}
                noteLoading={!checked && !dateInvalid && !retry}
                formatDelta={(d) => `${d.startsWith('-') ? '' : '+'}${format(d)}`}
                onChange={(value) => {
                  setAmounts((current) => ({ ...current, [wallet.id]: value }));
                }}
                onNoteChange={(value) => {
                  setNotesByDate((current) => ({
                    ...current,
                    [noteDate]: { ...current[noteDate], [wallet.id]: value },
                  }));
                }}
              />
            );
          })}
        </ul>
        <p className="text-muted-foreground text-meta">
          {t('check_in_skip_hint')} {t('check_in_includes_deposits')}
        </p>
        {mutation.isError && (
          <Banner variant="error">
            {archivedMeanwhile.length > 0
              ? t('check_in_archived', {
                  count: archivedMeanwhile.length,
                  wallets: archivedMeanwhile.join(', '),
                })
              : rejected
                ? t('check_in_rejected')
                : saveErrorText(mutation.error, t('balance_save_error'))}
          </Banner>
        )}
        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={
              filled.length === 0 || anyInvalid || dateInvalid || unchecked || mutation.isPending
            }
          >
            {mutation.isPending ? t('saving') : t('save_balances', { count: filled.length })}
          </Button>
        </div>
      </form>
    </PageContainer>
  );
}

interface CheckInRowProps {
  wallet: Wallet;
  value: string;
  invalid: boolean;
  /** The server's reason this wallet's balance was rejected (English, as sent). */
  serverError?: string | undefined;
  delta: string | null;
  lastLabel: string;
  /** Set when the chosen date already has a balance that saving replaces. */
  replaces?: string | undefined;
  note: string;
  noteReadOnly: boolean;
  noteLoading: boolean;
  /** Set when the balances for the chosen date could not be loaded. */
  onRetry?: (() => void) | undefined;
  formatDelta: (delta: string) => string;
  onChange: (value: string) => void;
  onNoteChange: (value: string) => void;
}

function CheckInRow({
  wallet,
  value,
  invalid,
  serverError,
  delta,
  lastLabel,
  replaces,
  note,
  noteReadOnly,
  noteLoading,
  onRetry,
  formatDelta,
  onChange,
  onNoteChange,
}: CheckInRowProps) {
  const { t } = useTranslation('investments');
  const id = `check-in-${wallet.id}`;

  return (
    <li className="bg-card grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto] sm:items-center">
      <div className="min-w-0">
        <label htmlFor={id} className="font-semibold break-words">
          {wallet.name}
        </label>
        <p className="text-muted-foreground text-meta">{lastLabel}</p>
        {replaces && <p className="text-meta font-medium">{replaces}</p>}
      </div>
      <div className="space-y-1 sm:w-48">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder={wallet.currency}
          value={value}
          aria-invalid={invalid || serverError !== undefined}
          aria-describedby={`${id}-hint`}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            onChange(e.target.value);
          }}
        />
        <p
          id={`${id}-hint`}
          className={cn(
            'text-meta tnum',
            invalid || serverError !== undefined
              ? 'text-destructive'
              : delta?.startsWith('-')
                ? 'text-destructive'
                : 'text-text-2',
          )}
          aria-live="polite"
        >
          {invalid
            ? t(amountErrorKey(value, wallet.currency, 'amount_invalid_short'), {
                currency: wallet.currency,
              })
            : (serverError ?? (delta === null ? '' : formatDelta(delta)))}
        </p>
      </div>
      {onRetry && (
        <div className="sm:col-span-2">
          <Banner variant="error" onRetry={onRetry} retryLabel={t('retry')}>
            {t('check_in_history_error', { name: wallet.name })}
          </Banner>
        </div>
      )}
      {value.trim() !== '' && (
        <Input
          className="sm:col-span-2"
          aria-label={t('note_for', { name: wallet.name })}
          placeholder={t(noteLoading ? 'loading' : 'note_optional')}
          maxLength={NOTE_MAX}
          value={note}
          readOnly={noteReadOnly}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            onNoteChange(e.target.value);
          }}
        />
      )}
    </li>
  );
}
