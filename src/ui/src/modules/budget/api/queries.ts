import { useHousehold } from '@modules/household';
import { isForbidden, loadFailed } from '@shared/api/httpError';
import {
  onlineManager,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';

import { api, checkResponse } from './client';
import { budgetQueryKeys } from './queryKeys';

import type {
  AccountVisibility,
  BudgetCurrency,
  ExpenseFilters,
  ExpenseInput,
  ImportRowInput,
  IncomeFilters,
  IncomeInput,
  RepaymentInput,
} from '../types';

/**
 * Refreshes everything after a save, which stays pending until then, so that the form shows what is
 * stored now. Offline there is nothing to wait for, and the queries refetch by themselves on
 * reconnect. Every save of this module has `networkMode: 'always'`: paused, it would be sent later
 * without the person asking.
 */
function refreshAfterSave(client: QueryClient) {
  if (!onlineManager.isOnline()) return undefined;
  return client.invalidateQueries({ queryKey: budgetQueryKeys.all() });
}

export function budgetOptions(subject: string | undefined, householdId: string | undefined) {
  return queryOptions({
    queryKey: budgetQueryKeys.budget(subject, householdId),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget', { signal });
      // Not initialised yet: a real "setup required" state, not an error and not empty data.
      if (result.response.status === 404) return null;
      checkResponse(result);
      if (!result.data) throw new Error('Missing budget response');
      return result.data;
    },
  });
}

export function useBudgetQuery(enabled = true) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...budgetOptions(auth.user?.profile.sub, household?.id),
    enabled: enabled && auth.isAuthenticated && !!household,
  });
}

export function accountsOptions(subject: string | undefined, householdId: string | undefined) {
  return queryOptions({
    queryKey: budgetQueryKeys.accounts(subject, householdId),
    queryFn: async ({ signal }) => {
      // Archived envelopes are returned too (they must be restorable); the page groups them.
      const result = await api.GET('/api/budget/accounts', {
        params: { query: { page: 1, pageSize: 100, includeArchived: true } },
        signal,
      });
      checkResponse(result);
      return result.data?.items ?? [];
    },
  });
}

export function useAccountsQuery(enabled = true) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...accountsOptions(auth.user?.profile.sub, household?.id),
    enabled: enabled && auth.isAuthenticated && !!household,
  });
}

export function categoriesOptions(subject: string | undefined, householdId: string | undefined) {
  return queryOptions({
    queryKey: budgetQueryKeys.categories(subject, householdId),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/categories', { signal });
      checkResponse(result);
      if (!result.data) throw new Error('Missing categories response');
      return result.data;
    },
  });
}

/** Every category, archived ones included. */
export function useCategoriesQuery() {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...categoriesOptions(auth.user?.profile.sub, household?.id),
    enabled: auth.isAuthenticated && !!household,
  });
}

export function expensesOptions(
  subject: string | undefined,
  householdId: string | undefined,
  filters: ExpenseFilters,
) {
  return queryOptions({
    queryKey: budgetQueryKeys.expenses(subject, householdId, { ...filters }),
    queryFn: async ({ signal }) => {
      const { categories, ...rest } = filters;
      const query = categories ? { ...rest, category: categories } : rest;
      const result = await api.GET('/api/budget/expenses', { params: { query }, signal });
      checkResponse(result);
      if (!result.data) throw new Error('Missing expenses response');
      return result.data;
    },
  });
}

export function useExpensesQuery(filters: ExpenseFilters, enabled = true) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...expensesOptions(auth.user?.profile.sub, household?.id, filters),
    enabled: enabled && auth.isAuthenticated && !!household,
  });
}

/** An error that a retry can help with goes first: one 403 must not take Retry away from the rest. */
function firstError(results: { error: Error | null }[]) {
  const errors = results.map((r) => r.error).filter((error) => error !== null);
  return errors.find((error) => !isForbidden(error)) ?? errors[0];
}

/** Newest `limit` expenses across the given envelopes: the endpoint filters by one envelope only. */
export function useLatestExpensesQuery(
  accountIds: string[],
  range: { from: string; to: string },
  limit: number,
  enabled = true,
) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQueries({
    queries: accountIds.map((accountId) => ({
      ...expensesOptions(auth.user?.profile.sub, household?.id, {
        ...range,
        accountId,
        page: 1,
        pageSize: limit,
      }),
      enabled: enabled && auth.isAuthenticated && !!household,
    })),
    combine: (results) => ({
      isPending: results.some((r) => r.isPending),
      isFetching: results.some((r) => r.isFetching),
      isError: results.some(loadFailed),
      error: firstError(results),
      refetch: () => {
        results.filter((r) => r.isError).forEach((r) => void r.refetch());
      },
      items: results
        .flatMap((r) => r.data?.items ?? [])
        .sort(
          (a, b) =>
            b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt),
        )
        .slice(0, limit),
    }),
  });
}

export function expenseOptions(
  subject: string | undefined,
  householdId: string | undefined,
  id: string,
) {
  return queryOptions({
    queryKey: budgetQueryKeys.expense(subject, householdId, id),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/expenses/{id}', {
        params: { path: { id } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing expense response');
      return result.data;
    },
  });
}

/** Reads an expense from the cache as it is now. For an event handler, whose props are from the last render. */
export function useCachedExpense() {
  const client = useQueryClient();
  const auth = useAuth();
  const { household } = useHousehold();
  return (id: string) =>
    client.getQueryData(expenseOptions(auth.user?.profile.sub, household?.id, id).queryKey);
}

export function useExpenseQuery(id: string) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...expenseOptions(auth.user?.profile.sub, household?.id, id),
    enabled: auth.isAuthenticated && !!household,
  });
}

export function settlementOptions(subject: string | undefined, householdId: string | undefined) {
  return queryOptions({
    queryKey: budgetQueryKeys.settlement(subject, householdId),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/settlement', { signal });
      checkResponse(result);
      if (!result.data) throw new Error('Missing settlement response');
      return result.data;
    },
  });
}

export function useSettlementQuery(enabled = true) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...settlementOptions(auth.user?.profile.sub, household?.id),
    enabled: enabled && auth.isAuthenticated && !!household,
  });
}

export function repaymentsOptions(
  subject: string | undefined,
  householdId: string | undefined,
  page: number,
  pageSize: number,
) {
  return queryOptions({
    queryKey: budgetQueryKeys.repayments(subject, householdId, page, pageSize),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/settlements', {
        params: { query: { page, pageSize } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing repayments response');
      return result.data;
    },
  });
}

export function useRepaymentsQuery(page: number, pageSize: number, enabled = true) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...repaymentsOptions(auth.user?.profile.sub, household?.id, page, pageSize),
    enabled: enabled && auth.isAuthenticated && !!household,
  });
}

type RepaymentAction =
  | { kind: 'record'; requestId: string; input: RepaymentInput }
  | { kind: 'void'; id: string; expectedRevision: number; reason: string };

async function mutateRepayment(action: RepaymentAction) {
  const result =
    action.kind === 'record'
      ? await api.POST('/api/budget/settlements', {
          body: { clientRequestId: action.requestId, ...action.input },
        })
      : await api.POST('/api/budget/settlements/{id}/void', {
          params: { path: { id: action.id } },
          body: { expectedRevision: action.expectedRevision, reason: action.reason },
        });
  checkResponse(result);
  return result.data;
}

export function useRepaymentMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: mutateRepayment,
    // Balances, suggestions and the history all hang off the budget key; a 409 refreshes them too.
    onSettled: () => refreshAfterSave(client),
  });
}

export type SummaryScope = 'shared' | 'personal';

export function summaryOptions(
  subject: string | undefined,
  householdId: string | undefined,
  month: string,
  scope: SummaryScope,
  owner: string | null,
) {
  return queryOptions({
    queryKey: budgetQueryKeys.summary(subject, householdId, month, scope, owner),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/summary', {
        params: { query: { month, scope, ...(owner ? { ownerPersonId: owner } : {}) } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing summary response');
      return result.data;
    },
  });
}

export function useSummaryQuery(
  month: string,
  scope: SummaryScope,
  owner: string | null,
  enabled = true,
) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...summaryOptions(auth.user?.profile.sub, household?.id, month, scope, owner),
    enabled: enabled && auth.isAuthenticated && !!household,
  });
}

/** One month's personal summary of each given person, in their order. */
export function useMemberSummariesQueries(month: string, owners: string[]) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQueries({
    queries: owners.map((owner) => ({
      ...summaryOptions(auth.user?.profile.sub, household?.id, month, 'personal', owner),
      enabled: auth.isAuthenticated && !!household,
    })),
  });
}

/** The month summaries for a range, one request each, sharing the overview's cache. */
export function useSummariesQuery(months: string[], scope: SummaryScope, owner: string | null) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQueries({
    queries: months.map((month) => ({
      ...summaryOptions(auth.user?.profile.sub, household?.id, month, scope, owner),
      enabled: auth.isAuthenticated && !!household,
    })),
    combine: (results) => ({
      isPending: results.some((r) => r.isPending),
      isFetching: results.some((r) => r.isFetching),
      isError: results.some(loadFailed),
      error: firstError(results),
      refetch: () => {
        results.filter((r) => r.isError).forEach((r) => void r.refetch());
      },
      data: months.map((month, i) => ({ month, envelopes: results[i]?.data?.envelopes ?? [] })),
    }),
  });
}

type LimitAction =
  | {
      kind: 'set';
      accountId: string;
      month: string;
      amount: string;
      expectedRevision: number | null;
    }
  | { kind: 'clear'; accountId: string; month: string; expectedRevision: number };

async function mutateLimit(action: LimitAction) {
  const params = { path: { id: action.accountId, month: action.month } };
  const result =
    action.kind === 'set'
      ? await api.PUT('/api/budget/accounts/{id}/limits/{month}', {
          params,
          body: { amount: action.amount, expectedRevision: action.expectedRevision },
        })
      : await api.DELETE('/api/budget/accounts/{id}/limits/{month}', {
          params: { ...params, query: { expectedRevision: action.expectedRevision } },
        });
  checkResponse(result);
}

export function useLimitMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: mutateLimit,
    // The summary carries each limit and its revision; a 409 refreshes it too.
    onSettled: () => refreshAfterSave(client),
  });
}

/** Fills the month's missing limits from the month before; reports how many it added. */
export function useCopyLimitsMutation(onCopied: (count: number) => void) {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: { month: string; scope: SummaryScope; owner: string | null }) => {
      const result = await api.POST('/api/budget/limits/{month}/copy-previous', {
        params: { path: { month: input.month } },
        body: { scope: input.scope, ownerPersonId: input.owner },
      });
      checkResponse(result);
      return result.data?.length ?? 0;
    },
    onSuccess: onCopied,
    onSettled: () => refreshAfterSave(client),
  });
}

type ExpenseAction =
  | { kind: 'create'; requestId: string; input: ExpenseInput }
  | {
      kind: 'update';
      requestId: string;
      id: string;
      expectedRevision: number;
      reason: string;
      input: ExpenseInput;
    }
  | { kind: 'void'; requestId: string; id: string; expectedRevision: number; reason: string };

async function mutateExpense(action: ExpenseAction) {
  const result = await (() => {
    if (action.kind === 'void')
      return api.POST('/api/budget/expenses/{id}/void', {
        params: { path: { id: action.id } },
        body: {
          clientRequestId: action.requestId,
          expectedRevision: action.expectedRevision,
          reason: action.reason,
        },
      });
    const { input } = action;
    const fields = {
      amount: input.amount,
      occurredOn: input.occurredOn,
      category: input.category,
      lines: input.lines,
      merchant: input.merchant,
      fundingSource: input.fundingSource,
      paidByPersonId: input.paidByPersonId,
      participantIds: input.participantIds,
      description: input.description ?? null,
    };
    return action.kind === 'create'
      ? api.POST('/api/budget/expenses', {
          body: { clientRequestId: action.requestId, accountId: input.accountId, ...fields },
        })
      : api.PUT('/api/budget/expenses/{id}', {
          params: { path: { id: action.id } },
          body: {
            clientRequestId: action.requestId,
            expectedRevision: action.expectedRevision,
            reason: action.reason,
            accountId: input.accountId,
            ...fields,
          },
        });
  })();
  checkResponse(result);
  return result.data;
}

export function useExpenseMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: mutateExpense,
    // Lists, details and (later) summaries all hang off the budget key; a 409 refreshes them too.
    onSettled: () => refreshAfterSave(client),
  });
}

export function incomesOptions(
  subject: string | undefined,
  householdId: string | undefined,
  filters: IncomeFilters,
) {
  return queryOptions({
    queryKey: budgetQueryKeys.incomes(subject, householdId, { ...filters }),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/incomes', { params: { query: filters }, signal });
      checkResponse(result);
      if (!result.data) throw new Error('Missing incomes response');
      return result.data;
    },
  });
}

export function useIncomesQuery(filters: IncomeFilters) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...incomesOptions(auth.user?.profile.sub, household?.id, filters),
    enabled: auth.isAuthenticated && !!household,
  });
}

export function incomeOptions(
  subject: string | undefined,
  householdId: string | undefined,
  id: string,
) {
  return queryOptions({
    queryKey: budgetQueryKeys.income(subject, householdId, id),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/budget/incomes/{id}', {
        params: { path: { id } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing income response');
      return result.data;
    },
  });
}

/** Asks the server for one income as it is now. A list may not show it any more: another month, or voided. */
export function useFetchIncome() {
  const client = useQueryClient();
  const auth = useAuth();
  const { household } = useHousehold();
  return (id: string) => client.query(incomeOptions(auth.user?.profile.sub, household?.id, id));
}

type IncomeAction =
  | {
      kind: 'create';
      requestId: string;
      input: IncomeInput;
      visibility: AccountVisibility;
      ownerPersonId: string | null;
    }
  | {
      kind: 'update';
      requestId: string;
      id: string;
      expectedRevision: number;
      reason: string;
      input: IncomeInput;
    }
  | { kind: 'void'; requestId: string; id: string; expectedRevision: number; reason: string };

async function mutateIncome(action: IncomeAction) {
  const result = await (() => {
    switch (action.kind) {
      case 'create':
        return api.POST('/api/budget/incomes', {
          body: {
            clientRequestId: action.requestId,
            visibility: action.visibility,
            ownerPersonId: action.ownerPersonId,
            ...action.input,
          },
        });
      case 'update':
        return api.PUT('/api/budget/incomes/{id}', {
          params: { path: { id: action.id } },
          body: {
            clientRequestId: action.requestId,
            expectedRevision: action.expectedRevision,
            reason: action.reason,
            ...action.input,
          },
        });
      case 'void':
        return api.POST('/api/budget/incomes/{id}/void', {
          params: { path: { id: action.id } },
          body: {
            clientRequestId: action.requestId,
            expectedRevision: action.expectedRevision,
            reason: action.reason,
          },
        });
    }
  })();
  checkResponse(result);
  return result.data;
}

export function useIncomeMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: mutateIncome,
    // The month's summary counts income too.
    onSettled: () => refreshAfterSave(client),
  });
}

type BudgetAction =
  | { kind: 'initialize'; currency: BudgetCurrency }
  | { kind: 'create'; name: string; visibility: AccountVisibility; ownerPersonId: string | null }
  | { kind: 'rename'; id: string; name: string; expectedRevision: number }
  | { kind: 'archive' | 'restore'; id: string; expectedRevision: number };

async function mutateBudget(action: BudgetAction) {
  const result = await (() => {
    switch (action.kind) {
      case 'initialize':
        return api.POST('/api/budget', { body: { currency: action.currency } });
      case 'create':
        return api.POST('/api/budget/accounts', {
          body: {
            name: action.name,
            visibility: action.visibility,
            ownerPersonId: action.ownerPersonId,
          },
        });
      case 'rename':
        return api.PUT('/api/budget/accounts/{id}', {
          params: { path: { id: action.id } },
          body: { name: action.name, expectedRevision: action.expectedRevision },
        });
      case 'archive':
        return api.POST('/api/budget/accounts/{id}/archive', {
          params: { path: { id: action.id } },
          body: { expectedRevision: action.expectedRevision },
        });
      case 'restore':
        return api.POST('/api/budget/accounts/{id}/restore', {
          params: { path: { id: action.id } },
          body: { expectedRevision: action.expectedRevision },
        });
    }
  })();
  checkResponse(result);
  return result.data;
}

export function useBudgetMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: mutateBudget,
    // A 409 means someone else changed the row: refetch either way so the next attempt is current.
    onSettled: () => refreshAfterSave(client),
  });
}

interface CategoryInput {
  name: string;
  icon: string;
  colour: string;
}

type CategoryAction =
  | { kind: 'create'; input: CategoryInput }
  | { kind: 'update'; code: string; expectedRevision: number; input: CategoryInput }
  | { kind: 'archive' | 'restore'; code: string; expectedRevision: number };

async function mutateCategory(action: CategoryAction) {
  const result = await (() => {
    if (action.kind === 'create') return api.POST('/api/budget/categories', { body: action.input });
    const { code, expectedRevision } = action;
    const params = { path: { code } };
    switch (action.kind) {
      case 'update':
        return api.PUT('/api/budget/categories/{code}', {
          params,
          body: { ...action.input, expectedRevision },
        });
      case 'archive':
        return api.POST('/api/budget/categories/{code}/archive', {
          params,
          body: { expectedRevision },
        });
      case 'restore':
        return api.POST('/api/budget/categories/{code}/restore', {
          params,
          body: { expectedRevision },
        });
    }
  })();
  checkResponse(result);
}

export function useCategoryMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: mutateCategory,
    // Names and colours show on every Budget screen; a 409 refreshes them too.
    onSettled: () => refreshAfterSave(client),
  });
}

/** Parses a statement file on the server. A POST, but read-only: only the expense lists are read again. */
export function useStatementPreviewMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    // A foreign row is compared with the expense list, which may have changed since the last preview.
    // Reset, not invalidated: with the old answer kept, a check that fails now would look like one that passed.
    onSuccess: () => {
      void client.resetQueries({ queryKey: budgetQueryKeys.allExpenses() });
    },
    mutationFn: async ({ accountId, file }: { accountId: string; file: File }) => {
      const result = await api.POST('/api/budget/imports/preview', {
        // The generated body types the file as a string; the serializer sends the real File.
        body: { file: file.name, budgetAccountId: accountId },
        bodySerializer: () => {
          const form = new FormData();
          form.append('file', file);
          form.append('budgetAccountId', accountId);
          return form;
        },
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing preview response');
      return result.data;
    },
  });
}

export function useImportMutation() {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (input: { requestId: string; accountId: string; rows: ImportRowInput[] }) => {
      const result = await api.POST('/api/budget/imports', {
        body: { clientRequestId: input.requestId, accountId: input.accountId, rows: input.rows },
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing import response');
      return result.data;
    },
    onSuccess: () => refreshAfterSave(client),
  });
}
