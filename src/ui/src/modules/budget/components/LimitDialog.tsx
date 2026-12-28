import {
  Banner,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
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
import { useLimitMutation } from '../api/queries';
import { amountErrorKey, normalizeLimit } from '../lib/money';

interface LimitDialogProps {
  accountId: string;
  accountName: string;
  month: string;
  currency: string;
  /** The current limit, when one is set. */
  limit: { amount: string; revision: number } | null;
  onClose: () => void;
  /** Gets the focus on close when a cleared limit has hidden the button that opened the dialog. */
  fallbackFocus?: React.RefObject<HTMLElement | null>;
}

export function LimitDialog({
  accountId,
  accountName,
  month,
  currency,
  limit: latest,
  onClose,
  fallbackFocus,
}: LimitDialogProps) {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useLimitMutation();
  // The version this dialog was opened with, so that a save cannot silently overwrite a change made since. A refused
  // save has told the user, and moves on to the latest one.
  const [limit, setLimit] = useState(latest);
  const conflict = errorStatus(mutation.error) === 409;
  if (conflict && latest?.revision !== limit?.revision) setLimit(latest);
  const [initialAmount] = useState(() => fmt.amountInput(limit?.amount ?? ''));
  const [amount, setAmount] = useState(initialAmount);
  const [touched, setTouched] = useState(false);
  const normalized = normalizeLimit(amount, currency);
  const invalid = touched && normalized === null;
  const done = (message: string) => ({
    onSuccess: () => {
      toast.success(t(message));
      onClose();
    },
  });
  return (
    <Dialog
      open
      unsaved={amount !== initialAmount && !mutation.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby="limit-description"
        {...(fallbackFocus ? { fallbackFocus } : {})}
      >
        <DialogTitle>
          {t('limit_title', { name: accountName, month: fmt.month(month) })}
        </DialogTitle>
        <DialogDescription id="limit-description">{t('limit_description')}</DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (normalized === null) return;
            mutation.mutate(
              {
                kind: 'set',
                accountId,
                month,
                amount: normalized,
                expectedRevision: limit?.revision ?? null,
              },
              done('limit_saved'),
            );
          }}
        >
          <Field
            id="limit-amount"
            label={t('limit_amount', { currency })}
            hint={t('limit_hint')}
            error={
              invalid
                ? t(amountErrorKey(amount, currency, 'limit_invalid'), { currency })
                : undefined
            }
          >
            <Input
              id="limit-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              aria-invalid={invalid}
              onChange={(event) => {
                setAmount(event.target.value);
              }}
            />
          </Field>
          {mutation.isError &&
            (conflict ? (
              <Banner variant="error">
                {limit
                  ? t('limit_conflict', { amount: fmt.money(limit.amount, { currency }) })
                  : t('limit_conflict_cleared')}
              </Banner>
            ) : (
              <Banner variant="error">{saveErrorText(mutation.error, t('limit_error'))}</Banner>
            ))}
          <div className="flex flex-wrap justify-between gap-2">
            {limit ? (
              <Button
                type="button"
                variant="ghost"
                disabled={mutation.isPending}
                onClick={() => {
                  mutation.mutate(
                    { kind: 'clear', accountId, month, expectedRevision: limit.revision },
                    done('limit_cleared'),
                  );
                }}
              >
                {t('limit_clear')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <DialogClose asChild>
                <Button type="button" variant="ghost">
                  {t('cancel')}
                </Button>
              </DialogClose>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? t('saving') : t('save')}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
