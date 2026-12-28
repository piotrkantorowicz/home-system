import { useHousehold } from '@modules/household';
import {
  onlineManager,
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';

import { todayInWarsaw } from '../lib/dates';
import { rangeFrom } from '../lib/netWorth';

import { api, checkResponse, errorStatus } from './client';
import { investmentsQueryKeys } from './queryKeys';

import type { HistoryRange } from '../lib/netWorth';
import type {
  Contribution,
  ContributionDirection,
  NetWorthScope,
  NewWallet,
  Wallet,
} from '../types';
import type { QueryClient } from '@tanstack/react-query';

export function walletsOptions(subject: string | undefined, householdId: string | undefined) {
  return queryOptions({
    queryKey: investmentsQueryKeys.wallets(subject, householdId),
    queryFn: async ({ signal }) => {
      // Archived wallets are returned too (they must be restorable); the page groups them.
      const result = await api.GET('/api/investments/wallets', {
        params: { query: { page: 1, pageSize: 100, includeArchived: true } },
        signal,
      });
      checkResponse(result);
      return result.data?.items ?? [];
    },
  });
}

export function useWalletsQuery(options?: { refetchOnMount: 'always' }) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...walletsOptions(auth.user?.profile.sub, household?.id),
    ...options,
    enabled: auth.isAuthenticated && !!household,
  });
}

export function walletOptions(
  subject: string | undefined,
  householdId: string | undefined,
  id: string,
) {
  return queryOptions({
    queryKey: investmentsQueryKeys.wallet(subject, householdId, id),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/investments/wallets/{id}', {
        params: { path: { id } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing wallet response');
      return result.data;
    },
    // A missing or invisible wallet is a 404 that will not go away on retry.
    retry: (count, error) => errorStatus(error) !== 404 && count < 2,
  });
}

export function useWalletQuery(id: string) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...walletOptions(auth.user?.profile.sub, household?.id, id),
    enabled: auth.isAuthenticated && !!household,
  });
}

/**
 * Asks the server for a wallet as it is now. The answer of this call is the one to show: a failed
 * background refetch may leave older data in the cache under a successful status.
 */
export function useLoadWallet() {
  const auth = useAuth();
  const { household } = useHousehold();
  const client = useQueryClient();
  return (id: string) =>
    client.query({
      ...walletOptions(auth.user?.profile.sub, household?.id, id),
      // The person has a button to ask again.
      retry: false,
    });
}

export function snapshotsOptions(
  subject: string | undefined,
  householdId: string | undefined,
  id: string,
  page: number,
  pageSize: number,
) {
  return queryOptions({
    queryKey: investmentsQueryKeys.snapshots(subject, householdId, id, page, pageSize),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/investments/wallets/{id}/snapshots', {
        params: { path: { id }, query: { page, pageSize } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing snapshots response');
      return result.data;
    },
  });
}

export function useSnapshotsQuery(id: string, page: number, pageSize: number) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...snapshotsOptions(auth.user?.profile.sub, household?.id, id, page, pageSize),
    enabled: auth.isAuthenticated && !!household,
  });
}

/** A wallet's balance on `to` and the one before it (or just the last two before it). */
export function snapshotsUpToOptions(
  subject: string | undefined,
  householdId: string | undefined,
  id: string,
  to: string,
) {
  return queryOptions({
    queryKey: investmentsQueryKeys.snapshotsUpTo(subject, householdId, id, to),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/investments/wallets/{id}/snapshots', {
        params: { path: { id }, query: { page: 1, pageSize: 2, to } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing snapshots response');
      return result.data.items;
    },
  });
}

/**
 * Whether a query's data is what the server says now. `status` alone is not enough: the query client
 * may put a failed or paused background refetch back to success to keep the old data on screen.
 */
export function isCurrent(query: {
  isSuccess: boolean;
  fetchStatus: string;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
}): boolean {
  return (
    query.isSuccess && query.fetchStatus === 'idle' && query.errorUpdatedAt <= query.dataUpdatedAt
  );
}

/**
 * The balances around `asOf` for the wallets that `needed` picks: those that may already have one on
 * that date.
 */
export function useCheckInHistoryQueries(
  wallets: readonly Wallet[],
  asOf: string,
  needed: (wallet: Wallet) => boolean,
) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQueries({
    queries: wallets.map((wallet) => ({
      ...snapshotsUpToOptions(auth.user?.profile.sub, household?.id, wallet.id, asOf),
      refetchOnMount: 'always' as const,
      enabled: auth.isAuthenticated && !!household && needed(wallet),
    })),
  });
}

/**
 * Refreshes everything after a save, which stays pending until then: when only the answer got lost,
 * the lists show what was saved before the form can send it again. Offline there is nothing to wait
 * for, and the queries refetch by themselves on reconnect. It goes with `networkMode: 'always'`:
 * paused, a save would be sent later without the person asking.
 */
function refreshAfterSave(client: QueryClient) {
  if (!onlineManager.isOnline()) return undefined;
  return client.invalidateQueries({ queryKey: investmentsQueryKeys.all() });
}

export type SnapshotAction =
  | {
      /** `correct` is the edit of a saved balance: the same request, but nothing waits after it. */
      kind: 'record' | 'correct';
      walletId: string;
      asOf: string;
      amount: string;
      note: string | null;
    }
  | { kind: 'delete'; walletId: string; asOf: string };

async function mutateSnapshot(action: SnapshotAction) {
  const params = { path: { id: action.walletId, asOf: action.asOf } };
  const result =
    action.kind === 'delete'
      ? await api.DELETE('/api/investments/wallets/{id}/snapshots/{asOf}', { params })
      : await api.PUT('/api/investments/wallets/{id}/snapshots/{asOf}', {
          params,
          body: { amount: action.amount, note: action.note },
        });
  checkResponse(result);
  return result.data;
}

export function useSnapshotMutation() {
  const auth = useAuth();
  const { household } = useHousehold();
  const client = useQueryClient();
  /**
   * Shows a corrected balance in the history that is loaded already. Only what was saved: the change
   * and the PLN value come with the refetch.
   */
  const showCorrected = (
    walletId: string,
    saved: { asOf: string; amount: string; note: string | null },
  ) => {
    const prefix = investmentsQueryKeys.snapshotsOf(
      auth.user?.profile.sub,
      household?.id,
      walletId,
    );
    const patch = <T extends { asOf: string }>(rows: T[]) =>
      rows.map((row) =>
        row.asOf === saved.asOf ? { ...row, amount: saved.amount, note: saved.note } : row,
      );
    client.setQueriesData<{ items: { asOf: string }[] } | { asOf: string }[]>(
      { queryKey: prefix },
      (cached) => {
        if (!cached) return undefined;
        return Array.isArray(cached) ? patch(cached) : { ...cached, items: patch(cached.items) };
      },
    );
  };
  return useMutation({
    mutationFn: mutateSnapshot,
    // The wallet's latest balance and the history both change.
    networkMode: 'always',
    onSuccess: (saved, action) => {
      if (action.kind === 'correct' && saved) showCorrected(action.walletId, saved);
    },
    onSettled: (_, __, action) => {
      const refreshed = refreshAfterSave(client);
      // An edit is safe to send again, so its form does not stay locked while requests hang.
      return action.kind === 'correct' ? undefined : refreshed;
    },
  });
}

export function contributionsOptions(
  subject: string | undefined,
  householdId: string | undefined,
  id: string,
  page: number,
  pageSize: number,
) {
  return queryOptions({
    queryKey: investmentsQueryKeys.contributions(subject, householdId, id, page, pageSize),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/investments/wallets/{id}/contributions', {
        params: { path: { id }, query: { page, pageSize } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing contributions response');
      return result.data;
    },
  });
}

export function useContributionsQuery(id: string, page: number, pageSize: number) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...contributionsOptions(auth.user?.profile.sub, household?.id, id, page, pageSize),
    enabled: auth.isAuthenticated && !!household,
  });
}

export type ContributionAction =
  | {
      kind: 'record';
      /** The same one when the same entry is sent again, so that it is recorded once. */
      requestId: string;
      walletId: string;
      date: string;
      direction: ContributionDirection;
      amount: string;
      note: string | null;
    }
  | {
      kind: 'update';
      walletId: string;
      contributionId: string;
      date: string;
      direction: ContributionDirection;
      amount: string;
      /** An empty string clears the saved note. */
      note: string;
      version: number;
    }
  | { kind: 'delete'; walletId: string; contributionId: string };

function sendContribution(action: ContributionAction) {
  switch (action.kind) {
    case 'record':
      return api.POST('/api/investments/wallets/{id}/contributions', {
        params: { path: { id: action.walletId } },
        body: {
          clientRequestId: action.requestId,
          date: action.date,
          direction: action.direction,
          amount: action.amount,
          note: action.note,
        },
      });
    case 'update':
      return api.PUT('/api/investments/wallets/{id}/contributions/{contributionId}', {
        params: { path: { id: action.walletId, contributionId: action.contributionId } },
        body: {
          date: action.date,
          direction: action.direction,
          amount: action.amount,
          note: action.note,
          version: action.version,
        },
      });
    case 'delete':
      return api.DELETE('/api/investments/wallets/{id}/contributions/{contributionId}', {
        params: { path: { id: action.walletId, contributionId: action.contributionId } },
      });
  }
}

async function mutateContribution(action: ContributionAction) {
  const result = await sendContribution(action);
  checkResponse(result);
  return result.data;
}

export function useContributionMutation() {
  const auth = useAuth();
  const { household } = useHousehold();
  const client = useQueryClient();
  /** Shows a corrected entry, with its new version, in the lists that are loaded already. */
  const showCorrected = (walletId: string, saved: Contribution) => {
    client.setQueriesData<{ items: Contribution[] }>(
      {
        queryKey: investmentsQueryKeys.contributionsOf(
          auth.user?.profile.sub,
          household?.id,
          walletId,
        ),
      },
      (cached) =>
        cached
          ? { ...cached, items: cached.items.map((c) => (c.id === saved.id ? saved : c)) }
          : undefined,
    );
  };
  return useMutation({
    mutationFn: mutateContribution,
    // Invested and gain change in the net worth and its history too.
    networkMode: 'always',
    onSuccess: (saved, action) => {
      // Without this, opening the entry again before the refetch would send the old version.
      if (action.kind === 'update' && saved) showCorrected(action.walletId, saved);
    },
    onSettled: (_, __, action) => {
      const refreshed = refreshAfterSave(client);
      return action.kind === 'update' ? undefined : refreshed;
    },
  });
}

export type WalletAction =
  | { kind: 'create'; wallet: NewWallet }
  | {
      kind: 'update';
      id: string;
      values: Pick<NewWallet, 'name' | 'institution' | 'kind' | 'visibility'>;
      version: number;
    }
  | { kind: 'archive' | 'restore' | 'delete'; id: string };

async function mutateWallet(action: WalletAction) {
  const result = await (() => {
    switch (action.kind) {
      case 'create':
        return api.POST('/api/investments/wallets', { body: action.wallet });
      case 'update':
        return api.PUT('/api/investments/wallets/{id}', {
          params: { path: { id: action.id } },
          body: { ...action.values, version: action.version },
        });
      case 'archive':
        return api.POST('/api/investments/wallets/{id}/archive', {
          params: { path: { id: action.id } },
        });
      case 'restore':
        return api.POST('/api/investments/wallets/{id}/restore', {
          params: { path: { id: action.id } },
        });
      case 'delete':
        return api.DELETE('/api/investments/wallets/{id}', {
          params: { path: { id: action.id } },
        });
    }
  })();
  // Nothing left to delete for this person: gone already, or no longer theirs to see. `null` says
  // that this request is not known to have removed it.
  if (action.kind === 'delete' && result.response.status === 404) return null;
  checkResponse(result);
  return result.data;
}

/** Drops everything cached about a deleted wallet, once no page reads it. */
export function useForgetWallet() {
  const client = useQueryClient();
  return (id: string) => {
    client.removeQueries({
      queryKey: investmentsQueryKeys.all(),
      predicate: (query) => query.queryKey.includes(id),
      type: 'inactive',
    });
  };
}

export function useWalletMutation() {
  const auth = useAuth();
  const { household } = useHousehold();
  const client = useQueryClient();
  /** Shows the wallet as the server answered it, in the lists that are loaded already. */
  const showSaved = (saved: Wallet) => {
    const subject = auth.user?.profile.sub;
    client.setQueryData(walletsOptions(subject, household?.id).queryKey, (wallets) => {
      if (!wallets) return undefined;
      // A new wallet goes last; the refetch puts it in the server's order.
      return wallets.some((w) => w.id === saved.id)
        ? wallets.map((w) => (w.id === saved.id ? saved : w))
        : [...wallets, saved];
    });
    client.setQueryData(walletOptions(subject, household?.id, saved.id).queryKey, (wallet) =>
      wallet ? saved : undefined,
    );
  };
  const takeOutOfLists = (id: string) => {
    client.setQueryData(walletsOptions(auth.user?.profile.sub, household?.id).queryKey, (wallets) =>
      wallets?.filter((w) => w.id !== id),
    );
  };
  return useMutation({
    mutationFn: mutateWallet,
    // Offline, a change fails and says so. Paused it would keep its dialog locked, and be sent
    // later without the person asking.
    networkMode: 'always',
    // Before the dialog closes: the archived section is there to take the focus, and the form opens
    // again with the version just saved, not with one that would conflict with it.
    onSuccess: (saved, action) => {
      if (action.kind === 'delete') takeOutOfLists(action.id);
      else if (saved) showSaved(saved);
    },
    // A 409 means the list is stale too, so refresh on failure as well. Nothing waits for it: the
    // dialog must not stay locked while requests that may hang are on their way.
    onSettled: (_, error, action) => {
      // A deleted wallet's own queries would only answer 404, under its page that is still open.
      const gone = action.kind === 'delete' && !error ? action.id : null;
      void client.invalidateQueries({
        queryKey: investmentsQueryKeys.all(),
        predicate: (query) => gone === null || !query.queryKey.includes(gone),
      });
    },
  });
}

export function netWorthOptions(
  subject: string | undefined,
  householdId: string | undefined,
  scope: NetWorthScope,
) {
  return queryOptions({
    queryKey: investmentsQueryKeys.netWorth(subject, householdId, scope),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/investments/net-worth', {
        params: { query: { scope } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing net worth response');
      return result.data;
    },
  });
}

export function useNetWorthQuery(scope: NetWorthScope) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...netWorthOptions(auth.user?.profile.sub, household?.id, scope),
    enabled: auth.isAuthenticated && !!household,
  });
}

/** Month-end net worth over the chosen range, up to today. */
export function netWorthHistoryOptions(
  subject: string | undefined,
  householdId: string | undefined,
  scope: NetWorthScope,
  range: HistoryRange,
) {
  return queryOptions({
    queryKey: investmentsQueryKeys.netWorthHistory(subject, householdId, scope, range),
    queryFn: async ({ signal }) => {
      // No `to`: the server's own today is the default, so a fast device clock can't be rejected.
      const result = await api.GET('/api/investments/net-worth/history', {
        params: { query: { scope, from: rangeFrom(todayInWarsaw(), range) } },
        signal,
      });
      checkResponse(result);
      if (!result.data) throw new Error('Missing net worth history response');
      return result.data.points;
    },
  });
}

export function useNetWorthHistoryQuery(scope: NetWorthScope, range: HistoryRange) {
  const auth = useAuth();
  const { household } = useHousehold();
  return useQuery({
    ...netWorthHistoryOptions(auth.user?.profile.sub, household?.id, scope, range),
    enabled: auth.isAuthenticated && !!household,
  });
}

export interface CheckInInput {
  asOf: string;
  /** `note: null` keeps the saved one; an empty string clears it. */
  entries: { walletId: string; amount: string; note: string | null }[];
}

/** Why the server rejected a check-in, per wallet id (from the 422 `errors`), if it said. */
export function checkInErrors(error: unknown): Record<string, string[]> | null {
  return typeof error === 'object' &&
    error !== null &&
    'errors' in error &&
    typeof error.errors === 'object' &&
    error.errors !== null
    ? (error.errors as Record<string, string[]>)
    : null;
}

export function useCheckInMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: CheckInInput) => {
      const result = await api.PUT('/api/investments/snapshots', {
        body: { asOf: input.asOf, entries: input.entries },
      });
      if (!result.response.ok) {
        const problem = result.error as { errors?: Record<string, string[]> } | undefined;
        throw Object.assign(new Error(`Check-in failed (${String(result.response.status)})`), {
          status: result.response.status,
          errors: problem?.errors ?? null,
        });
      }
      return result.data;
    },
    networkMode: 'always',
    onSettled: () => refreshAfterSave(client),
  });
}
