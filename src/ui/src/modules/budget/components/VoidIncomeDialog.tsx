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
import { useRequestId } from '@shared/hooks/useRequestId';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';
import { useIncomeMutation } from '../api/queries';

import type { Income } from '../types';
import type { RefObject } from 'react';

interface VoidIncomeDialogProps {
  income: Income;
  /** Takes the focus when the row is gone after the void. */
  fallbackFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

export function VoidIncomeDialog({ income, fallbackFocus, onClose }: VoidIncomeDialogProps) {
  const { t } = useTranslation('budget');
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useIncomeMutation();
  const requestId = useRequestId();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const trimmed = reason.trim();
  const invalid = trimmed.length === 0;
  return (
    <Dialog
      open
      unsaved={trimmed !== '' && !mutation.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent aria-describedby="void-description" fallbackFocus={fallbackFocus}>
        <DialogTitle>{t('void_income')}</DialogTitle>
        <DialogDescription id="void-description">{t('void_income_description')}</DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setTouched(true);
            if (invalid) return;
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
          {mutation.isError &&
            (errorStatus(mutation.error) === 409 ? (
              // The mutation has refetched, so the page behind this dialog is current.
              <Banner variant="error">
                {t(income.isVoided ? 'income_conflict_voided' : 'void_income_conflict')}
              </Banner>
            ) : (
              <Banner variant="error">
                {saveErrorText(mutation.error, t('expense_save_error'))}
              </Banner>
            ))}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                {t('cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={mutation.isPending}>
              {mutation.isPending ? t('saving') : t('void_income')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
