import { zodResolver } from '@hookform/resolvers/zod';
import { useHousehold } from '@modules/household';
import { loadFailed } from '@shared/api/httpError';
import { LoadError } from '@shared/components/LoadError';
import {
  Banner,
  Button,
  Checkbox,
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
import { useCloseWithoutAsking, useUnsavedInput } from '@shared/hooks/useUnsavedInput';
import { initials } from '@shared/lib/initials';
import { cn } from '@shared/lib/utils';
import { Split } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { errorStatus } from '../api/client';
import {
  useAccountsQuery,
  useCachedExpense,
  useCategoriesQuery,
  useBudgetQuery,
  useExpenseMutation,
  useExpensesQuery,
} from '../api/queries';
import { useCategories, withCurrent } from '../hooks/useCategories';
import { useEnvelopeLabel } from '../hooks/useEnvelopeLabel';
import { useReceiptScan } from '../hooks/useReceiptScan';
import { useSpendingScope } from '../hooks/useSpendingScope';
import { DEFAULT_CATEGORY } from '../lib/categories';
import { leftToAssign } from '../lib/categoryLines';
import { isIsoDate, shiftDays, todayLocal } from '../lib/dates';
import { readLastEnvelope, rememberEnvelope } from '../lib/lastEnvelope';
import { amountErrorKey, minorToDecimal, normalizeAmount, splitEqual, toMinor } from '../lib/money';

import { CategoryLinesField } from './CategoryLinesField';
import { NoEnvelopes } from './NoEnvelopes';
import { ScanReceiptButton } from './ScanReceiptButton';

import type { CategoryLinesValues } from './CategoryLinesField';
import type { Expense, ExpenseInput, FundingSource } from '../types';
import type { Receipt } from '@shared/assistant/readReceipt';
import type { Control } from 'react-hook-form';

interface ExpenseFormDialogProps {
  /** Present when correcting an expense; absent when recording a new one. */
  expense?: Expense;
  onClose: () => void;
}

interface Person {
  id: string;
  name: string;
  former: boolean;
}

const MAX_REASON = 200;
const MAX_DESCRIPTION = 80;
const MAX_MERCHANT = 80;
/** The fields that a receipt fills in, in the order on screen. */
const RECEIPT_FIELDS = ['amount', 'merchant', 'category', 'occurredOn'] as const;
const RECEIPT_LABELS = {
  amount: 'amount_label',
  merchant: 'merchant',
  category: 'category',
  occurredOn: 'date',
} as const;
type ReceiptValues = Partial<Record<(typeof RECEIPT_FIELDS)[number], string>>;
const HOUSEHOLD_PAYER = 'household';

function ExpenseForm({ expense: opened, onClose }: ExpenseFormDialogProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const saveErrorText = useSaveErrorText();
  const toast = useToast();
  const mutation = useExpenseMutation();
  const requestId = useRequestId();
  const { members, myPersonId } = useHousehold();
  const envelopeLabel = useEnvelopeLabel();
  const budget = useBudgetQuery();
  const accountsQuery = useAccountsQuery();
  const cachedExpense = useCachedExpense();
  // The version the fields were filled from. A refetch behind the form must not swap it, or a save would silently
  // overwrite a change the user has not seen; only `showLatest` replaces it, together with the fields.
  const [expense, setExpense] = useState(opened);
  /** The last refused save put somebody else's split in the place of the category chosen here. */
  const [tookLines, setTookLines] = useState(false);
  const editing = expense !== undefined;

  // A correction can only move between envelopes the same people see; the server enforces it.
  const current = accountsQuery.data?.find((a) => a.id === expense?.accountId);
  const accounts = (accountsQuery.data ?? []).filter((a) =>
    editing
      ? a.id === expense.accountId ||
        (!a.isArchived &&
          a.visibility === current?.visibility &&
          a.ownerPersonId === current.ownerPersonId)
      : !a.isArchived,
  );

  // Current adults, plus anyone already on the expense who has since left or been demoted.
  const people: Person[] = members
    .filter((m) => m.role === 'Owner' || m.role === 'Adult')
    .map((m) => ({ id: m.personId, name: m.displayName, former: false }));
  const addFormer = (id: string | null | undefined, name: string | null | undefined) => {
    if (id && !people.some((p) => p.id === id)) people.push({ id, name: name ?? '', former: true });
  };
  if (expense) {
    addFormer(expense.paidByPersonId, expense.paidByDisplayName);
    expense.shares.forEach((s) => {
      addFormer(s.personId, s.personDisplayName);
    });
  }
  const adultIds = people.filter((p) => !p.former).map((p) => p.id);

  // A new expense starts in an envelope of the scope on screen, so it does not vanish from the list:
  // the one used last if it is there, otherwise the first.
  const [params] = useSearchParams();
  const view = useSpendingScope(params);
  const inView = accounts.filter((a) =>
    view.scope === 'shared'
      ? a.visibility === 'Household'
      : a.visibility === 'Personal' && a.ownerPersonId === (view.owner ?? myPersonId),
  );
  const [lastEnvelope] = useState(() => readLastEnvelope(myPersonId));
  const initialAccount =
    expense?.accountId ??
    (inView.find((a) => a.id === lastEnvelope) ?? inView[0])?.id ??
    accounts.find((a) => a.visibility === 'Household')?.id ??
    accounts[0]?.id ??
    '';
  const currency = budget.data?.currency ?? '';
  const categories = useCategories();
  // A correction may keep a category that was archived since.
  const categoryOptions = (expense?.lines ?? []).reduce(
    (options, line) => withCurrent(options, line.category, categories.name),
    categories.active,
  );
  const firstCategory =
    (categories.active.find((c) => c.code === DEFAULT_CATEGORY) ?? categories.active[0])?.code ??
    DEFAULT_CATEGORY;
  const schema = z
    .object({
      amount: z.string().superRefine((v, ctx) => {
        if (normalizeAmount(v, currency) === null)
          ctx.addIssue({
            code: 'custom',
            message: t(amountErrorKey(v, currency, 'amount_invalid'), { currency }),
          });
      }),
      description: z.string().trim().max(MAX_DESCRIPTION, t('what_for_limit')),
      merchant: z.string().trim().max(MAX_MERCHANT, t('what_for_limit')),
      occurredOn: z.string().refine(isIsoDate, t('date_invalid')),
      category: z
        .string()
        .refine((v) => categoryOptions.some((c) => c.code === v), t('category_required')),
      // Empty for an expense that is not split.
      lines: z.array(z.object({ category: z.string(), amount: z.string() })),
      accountId: z.string().min(1, t('envelope_required')),
      fundingSource: z.enum(['Individual', 'HouseholdFunds']),
      paidByPersonId: z.string(),
      participantIds: z.array(z.string()),
      reason: z.string().trim().max(MAX_REASON, t('reason_limit')),
    })
    .superRefine((v, ctx) => {
      if (editing && v.reason.length === 0)
        ctx.addIssue({ code: 'custom', path: ['reason'], message: t('reason_required') });
      const refuseLine = (index: number, field: 'category' | 'amount', message: string) => {
        ctx.addIssue({ code: 'custom', path: ['lines', index, field], message });
      };
      v.lines.forEach((line, index) => {
        if (!categoryOptions.some((c) => c.code === line.category))
          refuseLine(index, 'category', t('category_required'));
        if (normalizeAmount(line.amount, currency) === null)
          refuseLine(
            index,
            'amount',
            t(amountErrorKey(line.amount, currency, 'amount_invalid'), { currency }),
          );
      });
      // On the last line, which takes the focus.
      if (
        v.lines.length > 0 &&
        v.lines.every((line) => normalizeAmount(line.amount, currency) !== null)
      ) {
        const left = leftToAssign(normalizeAmount(v.amount, currency), v.lines, currency);
        if (left !== null && left !== 0)
          refuseLine(
            v.lines.length - 1,
            'amount',
            t(left > 0 ? 'lines_left' : 'lines_over', {
              amount: fmt.money(minorToDecimal(Math.abs(left)), { currency }),
            }),
          );
      }
      const account = accounts.find((a) => a.id === v.accountId);
      if (account?.visibility === 'Household' && v.fundingSource === 'Individual') {
        if (!v.paidByPersonId)
          ctx.addIssue({ code: 'custom', path: ['paidByPersonId'], message: t('payer_required') });
        if (v.participantIds.length === 0)
          ctx.addIssue({
            code: 'custom',
            path: ['participantIds'],
            message: t('participants_required'),
          });
      }
    });

  const valuesOf = (source: Expense | undefined) => ({
    amount: fmt.amountInput(source?.amount ?? ''),
    description: source?.description ?? '',
    occurredOn: source?.occurredOn ?? todayLocal(),
    merchant: source?.merchant ?? '',
    category: source?.category ?? firstCategory,
    lines:
      source && source.lines.length > 1
        ? source.lines.map((line) => ({
            category: line.category,
            amount: fmt.amountInput(line.amount),
          }))
        : [],
    accountId: source?.accountId ?? initialAccount,
    fundingSource: (source?.fundingSource as FundingSource | undefined) ?? 'Individual',
    paidByPersonId:
      source?.paidByPersonId ??
      (myPersonId && adultIds.includes(myPersonId) ? myPersonId : (adultIds[0] ?? '')),
    participantIds: source ? source.shares.map((s) => s.personId) : adultIds,
    reason: '',
  });
  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    reset,
    setFocus,
    clearErrors,
    formState: { errors, isDirty, defaultValues },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: valuesOf(expense),
  });
  // Typed during "Save and add another": the reset after that save made it the clean state.
  const [carriedOver, setCarriedOver] = useState(false);
  useUnsavedInput((isDirty || carriedOver) && !mutation.isPending);
  const closeWithoutAsking = useCloseWithoutAsking();
  const values = useWatch({ control });
  const account = accounts.find((a) => a.id === values.accountId);
  const personal = account?.visibility === 'Personal';
  const shared = !personal;
  const split = shared && values.fundingSource === 'Individual';
  const participantIds = values.participantIds ?? [];
  const lines = useWatch({ control, name: 'lines' });
  const body = useRef<HTMLDivElement>(null);
  // What takes the focus after the next render, because the button that was pressed is gone.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current === null) return;
    body.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  }, [lines.length]);
  const splitCategories = () => {
    const first = getValues('category');
    changed.current.add('lines');
    focusNext.current = '[name="lines.0.amount"]';
    const second = categoryOptions.find((c) => c.code !== first)?.code ?? '';
    setValue(
      'lines',
      [first, second].map((code) => ({ category: code, amount: '' })),
      { shouldDirty: true },
    );
  };
  const toOneCategory = (category: string) => {
    changed.current.add('category').add('lines');
    focusNext.current = '[name="category"]:checked';
    setValue('category', category, { shouldDirty: true, shouldValidate: true });
    setValue('lines', [], { shouldDirty: true });
    clearErrors('lines');
  };

  const receipt = useReceiptScan();
  // What the last photo left: what it did not show, and what it shows instead of a typed value.
  const [scanned, setScanned] = useState<{
    filled: number;
    unread: ReceiptValues;
    differs: ReceiptValues;
    foreignCurrency: string | null;
  } | null>(null);
  // Written by a scan, so the next one may replace it.
  const fromReceipt = useRef<ReceiptValues>({});
  const fillFrom = (found: ReceiptValues) => {
    for (const name of RECEIPT_FIELDS) {
      const value = found[name];
      if (value === undefined) continue;
      // While a save runs these belong to the next expense, like typed ones.
      changed.current.add(name);
      fromReceipt.current[name] = value;
      // An emptied field gets its mark, not an error.
      setValue(name, value, { shouldDirty: true, shouldValidate: value !== '' });
    }
  };
  const applyReceipt = (read: Receipt) => {
    const isSplit = getValues('lines').length > 0;
    const found = {
      amount: read.total === null ? null : fmt.amountInput(read.total),
      merchant: read.merchant,
      category: categories.active.some((c) => c.code === read.category) ? read.category : null,
      occurredOn: read.occurredOn,
    };
    const empty = {
      amount: '',
      merchant: '',
      category: firstCategory,
      occurredOn: todayLocal(),
    };
    const fill: ReceiptValues = {};
    const unread: ReceiptValues = {};
    const differs: ReceiptValues = {};
    for (const name of RECEIPT_FIELDS) {
      // The receipt has one category, which says nothing about a split.
      if (name === 'category' && isSplit) continue;
      const now = getValues(name);
      const isOwn =
        now !== '' && now !== defaultValues?.[name] && now !== fromReceipt.current[name];
      const value = found[name];
      if (value === null) {
        if (isOwn) continue;
        // Nothing of an earlier photo stays.
        if (fromReceipt.current[name] !== undefined) fill[name] = empty[name];
        unread[name] = fill[name] ?? now;
      } else if (!isOwn) fill[name] = value;
      else if (!sameValue(name, now, value)) differs[name] = value;
    }
    fillFrom(fill);
    setAdded(null);
    setScanned({
      filled: Object.values(found).filter((value) => value !== null).length,
      unread,
      differs,
      foreignCurrency: read.foreignCurrency,
    });
  };
  const sameValue = (name: keyof ReceiptValues, a: string, b: string) => {
    if (name !== 'amount') return a.trim() === b;
    const [left, right] = [normalizeAmount(a, currency), normalizeAmount(b, currency)];
    return left !== null && right !== null && toMinor(left) === toMinor(right);
  };
  /** The mark stays until the field is changed. */
  const unreadHint = (name: keyof ReceiptValues) =>
    scanned?.unread[name] === undefined || scanned.unread[name] !== values[name]
      ? undefined
      : name === 'amount' && scanned.foreignCurrency !== null
        ? t('scan_foreign', { foreign: scanned.foreignCurrency, currency })
        : t('scan_unread');
  const differing = RECEIPT_FIELDS.flatMap((name) => {
    const value = scanned?.differs[name];
    if (value === undefined || (name === 'category' && lines.length > 0)) return [];
    const text =
      name === 'category'
        ? categories.name(value)
        : name === 'occurredOn'
          ? fmt.date(value)
          : value;
    return [`${t(RECEIPT_LABELS[name])}: ${text}`];
  });
  const categoryUnread = lines.length > 0 ? undefined : unreadHint('category');
  const memberName = (personId: string | null | undefined) =>
    members.find((m) => m.personId === personId)?.displayName ?? '';
  const ownerName = personal
    ? account.ownerPersonId === myPersonId
      ? t('you')
      : memberName(account.ownerPersonId)
    : '';

  // Possible duplicates come only from the authorised list, never from a separate check.
  const amount = normalizeAmount(values.amount ?? '', currency);
  const date = values.occurredOn ?? '';
  const hintFilters =
    amount && isIsoDate(date)
      ? {
          amount,
          categories:
            lines.length > 0 ? lines.map((l) => l.category) : [values.category ?? firstCategory],
          from: shiftDays(date, -2),
          to: shiftDays(date, 2),
          pageSize: 5,
          ...(expense ? { excludeId: expense.id } : {}),
        }
      : null;
  const hint = useExpensesQuery(hintFilters ?? {}, hintFilters !== null);
  const hintKey = JSON.stringify(hintFilters);
  const matches = hintFilters && hint.isSuccess ? hint.data.items : [];
  // The amount saved by "Save and add another". Said inside the form: a toast lies outside the dialog, so
  // tapping it would close the form, and on a phone it covers the buttons.
  const [added, setAdded] = useState<string | null>(null);
  // Names of the fields changed since the last submit.
  const changed = useRef(new Set<string>());
  // The error is the last thing in the body, and the focus can be at the top.
  useEffect(() => {
    if (mutation.isError && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [mutation.isError]);
  const [decision, setDecision] = useState<{ key: string; kind: 'keep' | 'skip' } | null>(null);
  const decided = decision?.key === hintKey ? decision.kind : null;
  const checking = hintFilters !== null && hint.isPending;
  const lookupFailed = hintFilters !== null && hint.isError;
  const blocked =
    checking || (matches.length > 0 && decided !== 'keep') || (lookupFailed && decided !== 'skip');

  const accountName = (id: string) => accountsQuery.data?.find((a) => a.id === id)?.name ?? '';
  const toggleParticipant = (id: string) => {
    const current = getValues('participantIds');
    setValue(
      'participantIds',
      current.includes(id) ? current.filter((p) => p !== id) : [...current, id],
      { shouldValidate: true, shouldDirty: true },
    );
  };

  const amountMinor = amount === null ? null : toMinor(amount);
  const shares =
    amountMinor !== null && split
      ? splitEqual(amountMinor, participantIds)
      : new Map<string, number>();
  const payer = values.fundingSource === 'HouseholdFunds' ? HOUSEHOLD_PAYER : values.paidByPersonId;
  const choosePayer = (choice: string) => {
    if (choice === HOUSEHOLD_PAYER) {
      setValue('fundingSource', 'HouseholdFunds', { shouldValidate: true, shouldDirty: true });
      return;
    }
    setValue('fundingSource', 'Individual', { shouldValidate: true, shouldDirty: true });
    setValue('paidByPersonId', choice, { shouldValidate: true, shouldDirty: true });
  };
  const personLabel = (p: Person) =>
    p.former ? t('former', { name: p.name }) : p.id === myPersonId ? t('you') : p.name;
  const saveLabel = mutation.isPending
    ? t('saving')
    : amount !== null
      ? t('save_amount', { amount: fmt.money(amount) })
      : t('save');
  const chip =
    'border-border bg-card text-text-2 hover:border-border-strong has-checked:border-primary has-checked:bg-accent has-checked:text-primary has-focus-visible:ring-ring flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold has-focus-visible:ring-2';

  /** After a refused save: the fields the user changed stay, the others show what the server has now. */
  const showLatest = (before: Expense) => {
    // The mutation has refetched by now. Still the same version: the refetch failed, and nothing can be shown.
    const latest = cachedExpense(before.id);
    if (!latest || latest.revision === before.revision) return;
    const typed = getValues();
    const old = valuesOf(before);
    const isChanged = (name: keyof typeof old) =>
      JSON.stringify(typed[name]) !== JSON.stringify(old[name]);
    // One choice on screen: who paid.
    const payerChanged = isChanged('fundingSource') || isChanged('paidByPersonId');
    // Likewise one category or several.
    const theirs = valuesOf(latest);
    // Lines saved meanwhile are shown, not replaced unseen by the one category chosen here.
    const splitByOther =
      theirs.lines.length > 0 &&
      typed.lines.length === 0 &&
      JSON.stringify(theirs.lines) !== JSON.stringify(old.lines);
    const categoryChanged = !splitByOther && (isChanged('category') || isChanged('lines'));
    setTookLines(splitByOther && (isChanged('category') || isChanged('lines')));
    reset(theirs);
    for (const name of Object.keys(old) as (keyof typeof old)[]) {
      const isPayer = name === 'fundingSource' || name === 'paidByPersonId';
      const isCategory = name === 'category' || name === 'lines';
      if (isPayer ? payerChanged : isCategory ? categoryChanged : isChanged(name))
        setValue(name, typed[name], { shouldDirty: true });
    }
    setExpense(latest);
  };

  // `another` keeps the form open for the next receipt: same date, envelope, payer and split.
  const save = (another: boolean) =>
    handleSubmit((data) => {
      if (blocked) return;
      // An answer that comes later belongs to no form.
      receipt.cancel();
      const note = data.description.trim();
      const merchant = data.merchant.trim();
      const total = normalizeAmount(data.amount, currency) ?? data.amount;
      const typed = data.lines.map((line) => ({
        category: line.category,
        amount: normalizeAmount(line.amount, currency) ?? line.amount,
      }));
      // The server refuses a category alone for a split expense, so that nothing drops the lines unasked.
      const unsplit = expense !== undefined && expense.lines.length > 1 && typed.length === 0;
      const sentLines = unsplit ? [{ category: data.category, amount: total }] : typed;
      const input: ExpenseInput = {
        accountId: data.accountId,
        amount: total,
        occurredOn: data.occurredOn,
        category: sentLines.length > 0 ? null : data.category,
        lines: sentLines.length > 0 ? sentLines : null,
        merchant: editing ? merchant : merchant || null,
        fundingSource: personal ? 'Individual' : data.fundingSource,
        paidByPersonId: split ? data.paidByPersonId : null,
        participantIds: split ? data.participantIds : [],
        description: note.length > 0 ? note : null,
      };
      setAdded(null);
      changed.current.clear();
      // Selected, so that typing the next amount while the save runs replaces this one.
      if (another) setFocus('amount', { shouldSelect: true });
      const reason = data.reason.trim();
      const key = requestId.idFor(JSON.stringify([input, reason, expense?.id, expense?.revision]));
      mutation.mutate(
        expense
          ? {
              kind: 'update',
              requestId: key,
              id: expense.id,
              expectedRevision: Number(expense.revision),
              reason,
              input,
            }
          : { kind: 'create', requestId: key, input },
        {
          onError: (error) => {
            if (!expense) return;
            // A voided expense is refused as invalid (422), not as a conflict.
            if (errorStatus(error) === 409 || cachedExpense(expense.id)?.isVoided)
              showLatest(expense);
          },
          onSuccess: () => {
            requestId.reset();
            if (!editing) rememberEnvelope(myPersonId, input.accountId);
            if (!another) {
              toast.success(t(editing ? 'expense_corrected' : 'expense_added'));
              onClose();
              return;
            }
            setAdded(input.amount);
            setDecision(null);
            setScanned(null);
            fromReceipt.current = {};
            // Whatever was changed while the save ran belongs to the next expense, so it stays.
            const now = getValues();
            const next = changed.current;
            const nextLines = [...next].some((name) => name.startsWith('lines'));
            setCarriedOver(
              next.has('amount') || next.has('description') || next.has('merchant') || nextLines,
            );
            // First the focus: reset drops the field refs until the next render.
            if (next.size === 0) setFocus('amount');
            reset({
              ...now,
              amount: next.has('amount') ? now.amount : '',
              description: next.has('description') ? now.description : '',
              merchant: next.has('merchant') ? now.merchant : '',
              category: next.has('category') ? now.category : firstCategory,
              lines: nextLines ? now.lines : [],
            });
            // The confirmation is at the top.
            if (body.current) body.current.scrollTop = 0;
          },
        },
      );
    });

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      noValidate
      onChange={(event) => {
        const { target } = event;
        if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement)
          changed.current.add(target.name);
      }}
      onSubmit={(event) => {
        void save(false)(event);
      }}
    >
      <div ref={body} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-2 md:px-6">
        {/* Always mounted, so that a screen reader hears the text when it comes. */}
        <p role="status" className="text-sm font-semibold empty:sr-only">
          {added !== null && t('expense_added_next', { amount: fmt.money(added), currency })}
        </p>
        {!editing && receipt.available && (
          <div className="space-y-2">
            <ScanReceiptButton
              isPending={receipt.isPending}
              disabled={mutation.isPending}
              onPhoto={(photo) => {
                setScanned(null);
                receipt.scan(photo, applyReceipt);
              }}
            />
            <p role="status" className="text-text-2 text-sm empty:sr-only">
              {receipt.isPending
                ? t('scan_reading')
                : scanned && t(scanned.filled > 0 ? 'scan_done' : 'scan_nothing')}
            </p>
            {receipt.error !== null && <Banner variant="error">{receipt.error}</Banner>}
            {differing.length > 0 && (
              <Banner variant="warning">
                <p>{t('scan_differs')}</p>
                <ul className="mt-1 font-semibold">
                  {differing.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (scanned) fillFrom(scanned.differs);
                      setScanned((last) => last && { ...last, differs: {} });
                    }}
                  >
                    {t('scan_use')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setScanned((last) => last && { ...last, differs: {} });
                    }}
                  >
                    {t('scan_keep')}
                  </Button>
                </div>
              </Banner>
            )}
          </div>
        )}
        <Field
          id="expense-amount"
          label={t('amount_label')}
          error={errors.amount?.message}
          hint={unreadHint('amount')}
          className="text-center md:text-left"
        >
          <div className="relative">
            <Input
              id="expense-amount"
              aria-label={t('amount', { currency })}
              inputMode="decimal"
              autoComplete="off"
              // REASON: the amount is the one thing this form is for (SPEC §5.3 asks for autofocus).
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              placeholder={fmt.amountInput('0.00')}
              className="h-16 pr-16 text-[36px] font-semibold md:pl-5"
              {...register('amount', { deps: 'lines' })}
              aria-invalid={!!errors.amount}
            />
            <span
              aria-hidden="true"
              className="text-text-2 pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-lg"
            >
              {currency}
            </span>
          </div>
        </Field>

        <Field
          id="expense-note"
          label={t('what_for')}
          hint={t('what_for_optional')}
          error={errors.description?.message}
        >
          <Input
            id="expense-note"
            maxLength={MAX_DESCRIPTION}
            autoComplete="off"
            {...register('description')}
            aria-invalid={!!errors.description}
          />
        </Field>

        <Field
          id="expense-merchant"
          label={t('merchant')}
          hint={unreadHint('merchant') ?? t('what_for_optional')}
          error={errors.merchant?.message}
        >
          <Input
            id="expense-merchant"
            maxLength={MAX_MERCHANT}
            autoComplete="off"
            {...register('merchant')}
            aria-invalid={!!errors.merchant}
          />
        </Field>

        <fieldset aria-describedby={categoryUnread ? 'expense-category-unread' : undefined}>
          <legend className="text-label text-text-2 mb-1.5 font-semibold">{t('category')}</legend>
          {lines.length > 0 ? (
            <CategoryLinesField
              // REASON: the field edits only `lines`, and Control is invariant in the form's values.
              control={control as unknown as Control<CategoryLinesValues>}
              options={categoryOptions}
              categoryName={categories.name}
              amount={amount}
              currency={currency}
              onSingle={toOneCategory}
              onLinesChange={() => {
                changed.current.add('lines');
              }}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {categoryOptions.map((c) => (
                <label key={c.code} className={chip}>
                  <input
                    type="radio"
                    value={c.code}
                    className="sr-only"
                    {...register('category')}
                  />
                  {c.name}
                </label>
              ))}
            </div>
          )}
          {lines.length === 0 && categoryOptions.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-2 gap-1 max-md:min-h-11"
              onClick={splitCategories}
            >
              <Split className="size-4" />
              {t('split_categories')}
            </Button>
          )}
          {categoryUnread && (
            <p id="expense-category-unread" className="text-muted-foreground text-label mt-1">
              {categoryUnread}
            </p>
          )}
          {errors.category && (
            <p role="alert" className="text-destructive text-label mt-1">
              {errors.category.message}
            </p>
          )}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="expense-envelope"
            label={t('envelope')}
            error={errors.accountId?.message}
            hint={editing ? t('envelope_move_hint') : undefined}
          >
            <Select
              id="expense-envelope"
              {...register('accountId')}
              aria-invalid={!!errors.accountId}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {envelopeLabel(a)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id="expense-date"
            label={t('date')}
            error={errors.occurredOn?.message}
            hint={
              unreadHint('occurredOn') ??
              (isIsoDate(date) && date > todayLocal() ? t('date_future') : undefined)
            }
          >
            <Controller
              name="occurredOn"
              control={control}
              render={({ field }) => (
                <DateInput id="expense-date" {...field} aria-invalid={!!errors.occurredOn} />
              )}
            />
          </Field>
        </div>

        {personal && (
          <p className="text-text-2 text-sm">{t('paid_by_owner', { name: ownerName })}</p>
        )}

        {shared && (
          <fieldset
            aria-describedby={errors.paidByPersonId?.message ? 'expense-payer-error' : undefined}
          >
            <legend className="text-label text-text-2 mb-1.5 font-semibold">{t('who_paid')}</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {people.map((p) => (
                <label key={p.id} className={chip}>
                  <input
                    type="radio"
                    name="expense-payer"
                    className="sr-only"
                    checked={payer === p.id}
                    onChange={() => {
                      choosePayer(p.id);
                    }}
                  />
                  <Avatar label={p.name} />
                  <span className="min-w-0 break-words">{personLabel(p)}</span>
                </label>
              ))}
              <label className={chip}>
                <input
                  type="radio"
                  name="expense-payer"
                  className="sr-only"
                  checked={payer === HOUSEHOLD_PAYER}
                  onChange={() => {
                    choosePayer(HOUSEHOLD_PAYER);
                  }}
                />
                <Avatar label={t('household_account_initial')} />
                <span className="min-w-0 break-words">{t('household_account')}</span>
              </label>
            </div>
            {errors.paidByPersonId?.message && (
              <p id="expense-payer-error" role="alert" className="text-destructive mt-1 text-xs">
                {errors.paidByPersonId.message}
              </p>
            )}
          </fieldset>
        )}
        {shared && values.fundingSource === 'HouseholdFunds' && (
          <p className="text-text-2 text-sm">{t('household_funds_note')}</p>
        )}

        {split && (
          <fieldset
            aria-describedby={errors.participantIds?.message ? 'expense-split-error' : undefined}
          >
            <legend className="text-label text-text-2 mb-1.5 font-semibold">
              {t('split_between')}
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {people.map((p) => {
                const on = participantIds.includes(p.id);
                const share = shares.get(p.id);
                return (
                  <label key={p.id} className={cn(chip, 'justify-between')}>
                    <span className="flex min-w-0 items-center gap-2">
                      <Checkbox
                        checked={on}
                        aria-label={p.former ? t('former', { name: p.name }) : p.name}
                        onChange={() => {
                          toggleParticipant(p.id);
                        }}
                      />
                      <span className="min-w-0 break-words">{personLabel(p)}</span>
                    </span>
                    <span className="tnum" aria-hidden="true">
                      {on && share !== undefined ? fmt.money(minorToDecimal(share)) : '–'}
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="text-muted-foreground mt-1.5 text-xs">{t('split_equal_note')}</p>
            {errors.participantIds?.message && (
              <p id="expense-split-error" role="alert" className="text-destructive text-xs">
                {errors.participantIds.message}
              </p>
            )}
          </fieldset>
        )}

        {editing && (
          <Field
            id="expense-reason"
            label={t('reason')}
            error={errors.reason?.message}
            hint={t('reason_hint')}
          >
            {/* Registered after the date: the form puts the focus on the first invalid field as registered. */}
            <Controller
              name="reason"
              control={control}
              render={({ field }) => (
                <Input
                  id="expense-reason"
                  maxLength={MAX_REASON}
                  {...field}
                  aria-invalid={!!errors.reason}
                />
              )}
            />
          </Field>
        )}

        <div role="status" aria-live="polite" className="space-y-2">
          {checking && <p className="text-text-2 text-sm">{t('duplicates_checking')}</p>}
          {matches.length > 0 && (
            <div className="border-border space-y-2 rounded-xl border p-3">
              <p className="text-sm font-semibold">
                {t('duplicates_title', { count: matches.length })}
              </p>
              <ul className="space-y-1 text-sm">
                {matches.map((m) => (
                  <li key={m.id}>
                    {fmt.date(m.occurredOn)} · {categories.namesOf(m)} ·{' '}
                    {fmt.money(m.amount, { currency })} · {accountName(m.accountId)} ·{' '}
                    {m.addedByDisplayName}
                  </li>
                ))}
              </ul>
              {decided === 'keep' ? (
                <p className="text-text-2 text-sm">{t('duplicates_kept')}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setDecision({ key: hintKey, kind: 'keep' });
                    }}
                  >
                    {t('keep_both')}
                  </Button>
                  {editing ? (
                    <DialogClose asChild>
                      <Button type="button" size="sm" variant="outline">
                        {t('cancel')}
                      </Button>
                    </DialogClose>
                  ) : (
                    // Not a DialogClose: the expense is already recorded, so there is nothing to ask about.
                    <Button type="button" size="sm" variant="outline" onClick={closeWithoutAsking}>
                      {t('cancel')}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
          {lookupFailed && (
            <Banner variant="warning">
              <p>{t('duplicates_failed')}</p>
              {decided === 'skip' ? (
                <p className="mt-1">{t('duplicates_skipped')}</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void hint.refetch();
                    }}
                  >
                    {t('retry')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDecision({ key: hintKey, kind: 'skip' });
                    }}
                  >
                    {t('save_without_checking')}
                  </Button>
                </div>
              )}
            </Banner>
          )}
        </div>

        {mutation.isError &&
          (expense && (errorStatus(mutation.error) === 409 || expense.isVoided) ? (
            <Banner variant="error">
              {t(expense.isVoided ? 'expense_conflict_voided' : 'expense_conflict')}
              {!expense.isVoided && tookLines && ` ${t('expense_conflict_split')}`}
            </Banner>
          ) : (
            <Banner variant="error">
              {errorStatus(mutation.error) === 422
                ? t('expense_rejected')
                : saveErrorText(mutation.error, t('expense_save_error'))}
            </Banner>
          ))}
      </div>

      {/* Outside the scrolling body, so Save stays reachable on a phone with the keyboard open. */}
      <div className="border-border bg-card flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6">
        <p className="text-text-2 text-sm max-md:hidden">
          {t('recorded_by_you', {
            name: members.find((m) => m.personId === myPersonId)?.displayName ?? '',
          })}
        </p>
        {/* Save comes first on a phone, where the buttons are stacked. */}
        <div className="flex flex-1 gap-2 max-md:w-full max-md:flex-col-reverse md:flex-none">
          <DialogClose asChild>
            <Button type="button" variant="outline" size="xl" className="max-md:hidden">
              {t('cancel')}
            </Button>
          </DialogClose>
          {!editing && (
            <Button
              type="button"
              variant="outline"
              size="xl"
              disabled={mutation.isPending || blocked}
              onClick={(event) => {
                void save(true)(event);
              }}
            >
              {t('save_and_add_another')}
            </Button>
          )}
          <Button type="submit" size="xl" disabled={mutation.isPending || blocked}>
            {saveLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Avatar({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="bg-accent text-accent-foreground grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold"
    >
      {initials(label)}
    </span>
  );
}

/** How long the form waits for the household's categories before it offers the built-in ones. */
const CATEGORIES_WAIT_MS = 2000;

/**
 * The form's defaults (envelope, payer) depend on the envelope list, so wait for it — otherwise a
 * form opened before the list arrived would start with no envelope chosen.
 */
export function ExpenseFormDialog(props: ExpenseFormDialogProps) {
  const { t } = useTranslation('budget');
  const accounts = useAccountsQuery();
  const categories = useCategoriesQuery();
  const [waitedForCategories, setWaitedForCategories] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setWaitedForCategories(true);
    }, CATEGORIES_WAIT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  // Worth a short wait only: the built-in categories stand in when the list is late or failed once.
  // It stays true, because going back to "Loading" for a retry would close the form and start over.
  const [categoriesSettled, setCategoriesSettled] = useState(false);
  if (
    !categoriesSettled &&
    (!categories.isPending || categories.failureCount > 0 || waitedForCategories)
  )
    setCategoriesSettled(true);
  const editing = props.expense !== undefined;
  // One dialog for both states: a second one would take the opener's place for the returning focus.
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 max-md:inset-0 max-md:top-0 max-md:left-0 max-md:h-dvh max-md:max-h-none max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-none max-md:border-0 md:max-w-[560px]"
        aria-describedby="expense-description"
      >
        <div className="shrink-0 px-5 pt-5 pb-3 md:px-6 md:pt-6">
          <DialogTitle>{editing ? t('correct_expense') : t('add_expense')}</DialogTitle>
          <DialogDescription id="expense-description" className="sr-only">
            {editing ? t('correct_description') : t('add_description')}
          </DialogDescription>
        </div>
        {accounts.isSuccess && categoriesSettled ? (
          editing || accounts.data.some((a) => !a.isArchived) ? (
            <ExpenseForm {...props} />
          ) : (
            <div className="px-5 pb-6 md:px-6">
              <NoEnvelopes />
            </div>
          )
        ) : (
          <div className="px-5 pb-6 md:px-6">
            {loadFailed(accounts) ? (
              <LoadError queries={[accounts]} />
            ) : (
              <p role="status">{t('loading')}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
