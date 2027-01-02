import { zodResolver } from '@hookform/resolvers/zod';
import { useHousehold } from '@modules/household';
import {
  Banner,
  Button,
  DateInput,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Select,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { useRequestId } from '@shared/hooks/useRequestId';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { errorStatus } from '../api/client';
import { useFetchIncome, useIncomeMutation } from '../api/queries';
import { useBudgetAccess } from '../hooks/useBudgetAccess';
import { isIsoDate, todayLocal } from '../lib/dates';
import { amountErrorKey, normalizeAmount } from '../lib/money';

import type { AccountVisibility, Income, IncomeInput } from '../types';
import type { RefObject } from 'react';

const MAX_TEXT = 80;
const MAX_REASON = 200;

export interface SavedIncome {
  receivedOn: string;
  visibility: AccountVisibility;
  ownerPersonId: string | null;
}

interface IncomeFormDialogProps {
  /** Present when correcting; absent when adding. */
  income?: Income;
  currency: string;
  /** Whose income is on screen: the first choice for a new private one. */
  owner?: string | null;
  /** Takes the focus when a correction moved the row out of the list. */
  fallbackFocus: RefObject<HTMLElement | null>;
  onSaved: (income: SavedIncome) => void;
  onClose: () => void;
}

type Conflict = 'changed' | 'voided' | 'unread';

export function IncomeFormDialog({
  income: opened,
  currency,
  owner = null,
  fallbackFocus,
  onSaved,
  onClose,
}: IncomeFormDialogProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useIncomeMutation();
  const fetchIncome = useFetchIncome();
  const requestId = useRequestId();
  const { level } = useBudgetAccess();
  const { members, myPersonId } = useHousehold();
  const adult = level === 'adult';
  const managed = members.filter((m) => adult && m.isManaged);
  // The version the fields were filled from; only a refused save moves on to a newer one.
  const [income, setIncome] = useState(opened);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const editing = income !== undefined;

  const schema = z
    .object({
      amount: z.string().superRefine((value, ctx) => {
        if (normalizeAmount(value, currency) === null)
          ctx.addIssue({
            code: 'custom',
            message: t(amountErrorKey(value, currency, 'amount_invalid'), { currency }),
          });
      }),
      source: z
        .string()
        .trim()
        .min(1, t('income_source_required'))
        .max(MAX_TEXT, t('what_for_limit')),
      receivedOn: z.string().refine(isIsoDate, t('date_invalid')),
      note: z.string().trim().max(MAX_TEXT, t('what_for_limit')),
      visibility: z.enum(['Household', 'Personal']),
      ownerPersonId: z.string(),
      reason: z.string().trim().max(MAX_REASON, t('reason_limit')),
    })
    .superRefine((v, ctx) => {
      if (editing && v.reason.length === 0)
        ctx.addIssue({ code: 'custom', path: ['reason'], message: t('reason_required') });
    });
  const valuesOf = (source: Income | undefined) => ({
    amount: fmt.amountInput(source?.amount ?? ''),
    source: source?.source ?? '',
    receivedOn: source?.receivedOn ?? todayLocal(),
    note: source?.note ?? '',
    // Private first: nothing may publish a salary by accident.
    visibility: (source?.visibility ?? 'Personal') as AccountVisibility,
    ownerPersonId: source?.ownerPersonId ?? owner ?? myPersonId ?? '',
    reason: '',
  });
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isDirty, dirtyFields },
  } = useForm({ resolver: zodResolver(schema), defaultValues: valuesOf(income) });
  // The first field with an error takes the focus, in this order; the date would register last by itself.
  for (const name of ['amount', 'source', 'receivedOn'] as const) register(name);
  const visibility = useWatch({ control, name: 'visibility' });
  const receivedOn = useWatch({ control, name: 'receivedOn' });
  const ownerPersonId = useWatch({ control, name: 'ownerPersonId' });
  const ofManaged = visibility === 'Personal' && ownerPersonId !== myPersonId;
  // Read here, because the form only tracks what a render has asked for.
  const anyDirty = isDirty || Object.keys(dirtyFields).length > 0;

  /** After a refused save: the fields the user changed stay, the others show what the server has now. */
  const showLatest = async (before: Income) => {
    try {
      const latest = await fetchIncome(before.id);
      if (latest.isVoided) {
        setConflict('voided');
        return true;
      }
      if (latest.revision === before.revision) return false;
      reset(valuesOf(latest), { keepDirtyValues: true });
      setIncome(latest);
      setConflict('changed');
      return true;
    } catch {
      return false;
    }
  };

  const save = handleSubmit((data) => {
    const input: IncomeInput = {
      amount: normalizeAmount(data.amount, currency) ?? data.amount,
      receivedOn: data.receivedOn,
      source: data.source,
      note: data.note.length > 0 ? data.note : null,
    };
    const ownerId = data.visibility === 'Personal' ? data.ownerPersonId : null;
    const key = requestId.idFor(
      JSON.stringify([input, data.visibility, ownerId, data.reason, income?.id, income?.revision]),
    );
    setConflict(null);
    mutation.mutate(
      income
        ? {
            kind: 'update',
            requestId: key,
            id: income.id,
            expectedRevision: Number(income.revision),
            reason: data.reason,
            input,
          }
        : {
            kind: 'create',
            requestId: key,
            input,
            visibility: data.visibility,
            ownerPersonId: ownerId,
          },
      {
        onSuccess: () => {
          requestId.reset();
          toast.success(t(income ? 'income_corrected' : 'income_added'));
          onSaved({
            receivedOn: input.receivedOn,
            visibility: data.visibility,
            ownerPersonId: ownerId,
          });
          onClose();
        },
        onError: (error) => {
          const status = errorStatus(error);
          // A voided income is refused as invalid (422), not as a conflict.
          if (!income || (status !== 409 && status !== 422)) return;
          void showLatest(income).then((shown) => {
            if (!shown && status === 409) setConflict('unread');
          });
        },
      },
    );
  });

  return (
    <Dialog
      open
      unsaved={anyDirty && !mutation.isPending}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto"
        aria-describedby="income-description"
        fallbackFocus={fallbackFocus}
      >
        <DialogTitle>{t(editing ? 'correct_income' : 'add_income')}</DialogTitle>
        <DialogDescription id="income-description">
          {t(editing ? 'income_correct_description' : 'income_add_description')}
        </DialogDescription>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            void save(event);
          }}
        >
          <Field
            id="income-amount"
            label={t('amount', { currency })}
            error={errors.amount?.message}
          >
            <Input
              id="income-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder={fmt.amountInput('0.00')}
              {...register('amount')}
              aria-invalid={!!errors.amount}
            />
          </Field>
          <Field
            id="income-source"
            label={t('income_source')}
            hint={t('income_source_hint')}
            error={errors.source?.message}
          >
            <Input
              id="income-source"
              maxLength={MAX_TEXT}
              autoComplete="off"
              {...register('source')}
              aria-invalid={!!errors.source}
            />
          </Field>
          <Field
            id="income-date"
            label={t('income_received_on')}
            error={errors.receivedOn?.message}
            hint={isIsoDate(receivedOn) && receivedOn > todayLocal() ? t('date_future') : undefined}
          >
            <Controller
              name="receivedOn"
              control={control}
              render={({ field }) => (
                <DateInput id="income-date" {...field} aria-invalid={!!errors.receivedOn} />
              )}
            />
          </Field>
          <Field
            id="income-note"
            label={t('income_note')}
            hint={t('what_for_optional')}
            error={errors.note?.message}
          >
            <Input
              id="income-note"
              maxLength={MAX_TEXT}
              autoComplete="off"
              {...register('note')}
              aria-invalid={!!errors.note}
            />
          </Field>
          {!editing && adult && (
            <Field id="income-audience" label={t('income_audience')} hint={t('income_fixed')}>
              <Select id="income-audience" {...register('visibility')}>
                <option value="Personal">{t('income_private')}</option>
                <option value="Household">{t('income_shared')}</option>
              </Select>
            </Field>
          )}
          {!editing && visibility === 'Personal' && managed.length > 0 && (
            <Field id="income-owner" label={t('income_owner')}>
              <Select id="income-owner" {...register('ownerPersonId')}>
                <option value={myPersonId ?? ''}>{t('you')}</option>
                {managed.map((m) => (
                  <option key={m.personId} value={m.personId}>
                    {m.displayName}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <p aria-live="polite" className="text-text-2 text-sm">
            {visibility === 'Household'
              ? t('income_privacy_shared')
              : t(ofManaged ? 'income_privacy_managed' : 'income_privacy_private')}
          </p>
          {editing && (
            <Field
              id="income-reason"
              label={t('reason')}
              hint={t('reason_hint')}
              error={errors.reason?.message}
            >
              <Input
                id="income-reason"
                maxLength={MAX_REASON}
                {...register('reason')}
                aria-invalid={!!errors.reason}
              />
            </Field>
          )}
          {mutation.isError && (
            <Banner variant="error">
              {conflict === null &&
                saveErrorText(
                  mutation.error,
                  t(errorStatus(mutation.error) === 422 ? 'income_rejected' : 'expense_save_error'),
                )}
              {conflict === 'changed' && t('income_conflict')}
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
            <Button type="submit" disabled={mutation.isPending || conflict === 'voided'}>
              {mutation.isPending ? t('saving') : t('save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
