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
import { useRequestId } from '@shared/hooks/useRequestId';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useFetchIncome, useIncomeMutation } from '../api/queries';

import type { Income } from '../types';
import type { RefObject } from 'react';

interface VoidIncomeDialogProps {
  income: Income;
  currency: string;
  /** Takes the focus when the row is gone after the void. */
  fallbackFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

type Conflict = 'changed' | 'voided' | 'unread';

export function VoidIncomeDialog({
  income: opened,
  currency,
  fallbackFocus,
  onClose,
}: VoidIncomeDialogProps) {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useIncomeMutation();
  const fetchIncome = useFetchIncome();
  const requestId = useRequestId();
  // What the person sees and voids; only a refused void moves on to a newer version.
  const [income, setIncome] = useState(opened);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const trimmed = reason.trim();
  const invalid = trimmed.length === 0;
  /** Loaded by itself: the change may have moved the income out of the list behind this dialog. */
  const showLatest = async () => {
    try {
      const latest = await fetchIncome(income.id);
      setIncome(latest);
      setConflict(latest.isVoided ? 'voided' : 'changed');
    } catch {
      setConflict('unread');
    }
  };
  return (
    <Dialog
      open
      unsaved={trimmed !== '' && !mutation.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        aria-describedby="void-description"
        fallbackFocus={fallbackFocus}
      >
        <DialogTitle>{t('void_income')}</DialogTitle>
        <DialogDescription id="void-description">{t('void_income_description')}</DialogDescription>
        <p className="font-semibold break-words">
          {`${income.source} · ${fmt.money(income.amount, { currency })} · ${fmt.date(income.receivedOn)}`}
        </p>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (invalid) return;
            setConflict(null);
            mutation.mutate(
              {
                kind: 'void',
                requestId: requestId.idFor(JSON.stringify([income.id, income.revision, trimmed])),
                id: income.id,
                expectedRevision: Number(income.revision),
                reason: trimmed,
              },
              {
                onSuccess: () => {
                  requestId.reset();
                  toast.success(t('income_voided'));
                  onClose();
                },
                onError: (error) => {
                  if (errorStatus(error) === 409) void showLatest();
                },
              },
            );
          }}
        >
          <Field
            id="void-reason"
            label={t('reason')}
            hint={t('reason_hint')}
            error={touched && invalid ? t('reason_required') : undefined}
          >
            <Input
              id="void-reason"
              value={reason}
              maxLength={200}
              aria-invalid={touched && invalid}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          </Field>
          {mutation.isError && (
            <Banner variant="error">
              {conflict === null && saveErrorText(mutation.error, t('expense_save_error'))}
              {conflict === 'changed' && t('void_income_conflict')}
              {conflict === 'voided' && t('income_conflict_voided')}
              {conflict === 'unread' && t('income_conflict_unread')}
            </Banner>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={mutation.isPending || conflict === 'voided'}
            >
              {mutation.isPending ? t('saving') : t('void_income')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
