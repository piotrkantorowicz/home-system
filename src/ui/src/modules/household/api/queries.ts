import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from 'react-oidc-context';

import { api, checkResponse } from './client';
import { householdQueryKeys } from './queryKeys';

import type { Household, HouseholdRole } from '../types';
import type { QueryClient } from '@tanstack/react-query';

const MEMBERSHIP_CHECK_MS = 5 * 60_000;

export interface HouseholdState {
  household: Household | null;
  myPersonId: string | null;
  /** Name of a household the caller was in until somebody else ended that membership. */
  removedFrom?: string;
}

export function householdOptions(subject: string | undefined) {
  return queryOptions({
    queryKey: householdQueryKeys.me(subject),
    queryFn: async ({ signal, client }): Promise<HouseholdState> => {
      // Sync before loading the authoritative household state and admitting feature routes.
      // Signing in never joins a household by itself — only an explicit invitation accept does.
      const sync = await api.POST('/api/persons/me/sync', { signal });
      checkResponse(sync);
      const myPersonId = sync.data?.personId ?? null;

      const result = await api.GET('/api/households/me', { signal });
      if (result.response.status === 404) {
        // A membership that was there a moment ago and that this session did not end itself.
        const previous = client.getQueryData<HouseholdState>(householdQueryKeys.me(subject));
        const removedFrom = previous?.household?.name ?? previous?.removedFrom;
        return { household: null, myPersonId, ...(removedFrom ? { removedFrom } : {}) };
      }
      checkResponse(result);
      if (!result.data) throw new Error('Missing household response');

      return { household: result.data, myPersonId };
    },
  });
}

export function useHouseholdQuery() {
  const auth = useAuth();
  return useQuery({
    ...householdOptions(auth.user?.profile.sub),
    enabled: auth.isAuthenticated,
    // Someone who was removed can still tick the shopping list, in their own scope. No request is
    // refused then, so only asking again tells them. A hidden tab does not ask.
    refetchInterval: ({ state }) => (state.data?.household ? MEMBERSHIP_CHECK_MS : false),
  });
}

export function invitationsOptions(id: string, subject: string | undefined) {
  return queryOptions({
    queryKey: householdQueryKeys.invitations(id, subject),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/households/{id}/invitations', {
        params: { path: { id } },
        signal,
      });
      checkResponse(result);
      return result.data ?? [];
    },
  });
}

export function useInvitations(id: string, enabled: boolean) {
  const auth = useAuth();
  return useQuery({ ...invitationsOptions(id, auth.user?.profile.sub), enabled });
}

export function myInvitationsOptions(subject: string | undefined) {
  return queryOptions({
    queryKey: householdQueryKeys.mine(subject),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/households/invitations/mine', { signal });
      checkResponse(result);
      return result.data ?? [];
    },
  });
}

export function useMyInvitations(enabled: boolean) {
  const auth = useAuth();
  return useQuery({ ...myInvitationsOptions(auth.user?.profile.sub), enabled });
}

export function takeoverRequestsOptions(subject: string | undefined) {
  return queryOptions({
    queryKey: householdQueryKeys.takeoverRequests(subject),
    queryFn: async ({ signal }) => {
      const result = await api.GET('/api/persons/me/takeover-requests', { signal });
      checkResponse(result);
      return result.data ?? [];
    },
  });
}

export function useTakeoverRequests() {
  const auth = useAuth();
  return useQuery(takeoverRequestsOptions(auth.user?.profile.sub));
}

type HouseholdAction =
  | { kind: 'create'; name: string }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'delete' | 'leave'; id: string }
  | { kind: 'remove'; id: string; personId: string }
  | { kind: 'role'; id: string; personId: string; role: HouseholdRole }
  | { kind: 'managed'; id: string; displayName: string; role: HouseholdRole }
  | { kind: 'rename-member'; id: string; personId: string; displayName: string }
  | { kind: 'convert'; id: string; personId: string; email: string }
  | { kind: 'invite'; id: string; email: string; role: HouseholdRole }
  | { kind: 'revoke'; id: string; invitationId: string }
  | { kind: 'accept-invitation'; invitationId: string }
  | { kind: 'decline-invitation'; invitationId: string }
  | { kind: 'accept-takeover'; personId: string }
  | { kind: 'decline-takeover'; personId: string };

async function mutateHousehold(action: HouseholdAction) {
  const result = await (() => {
    if (action.kind === 'create')
      return api.POST('/api/households', { body: { name: action.name } });
    if (action.kind === 'accept-invitation' || action.kind === 'decline-invitation') {
      const verb = action.kind === 'accept-invitation' ? 'accept' : 'decline';
      return api.POST(`/api/households/invitations/{invitationId}/${verb}`, {
        params: { path: { invitationId: action.invitationId } },
      });
    }
    if (action.kind === 'accept-takeover' || action.kind === 'decline-takeover') {
      const verb = action.kind === 'accept-takeover' ? 'accept' : 'decline';
      return api.POST(`/api/persons/me/takeover-requests/{personId}/${verb}`, {
        params: { path: { personId: action.personId } },
      });
    }
    const params = { path: { id: action.id } };
    switch (action.kind) {
      case 'rename':
        return api.PUT('/api/households/{id}', { params, body: { name: action.name } });
      case 'delete':
        return api.DELETE('/api/households/{id}', { params });
      case 'leave':
        return api.POST('/api/households/{id}/leave', { params });
      case 'remove':
        return api.DELETE('/api/households/{id}/members/{personId}', { params: { path: action } });
      case 'role':
        return api.PUT('/api/households/{id}/members/{personId}/role', {
          params: { path: action },
          body: { role: action.role },
        });
      case 'managed':
        return api.POST('/api/households/{id}/managed-members', {
          params,
          body: { displayName: action.displayName, role: action.role, email: null, nickname: null },
        });
      case 'rename-member':
        return api.PUT('/api/households/{id}/members/{personId}/name', {
          params: { path: action },
          body: { displayName: action.displayName },
        });
      case 'convert':
        return api.POST('/api/households/{id}/members/{personId}/convert-to-account', {
          params: { path: action },
          body: { email: action.email },
        });
      case 'invite':
        return api.POST('/api/households/{id}/invitations', {
          params,
          body: { email: action.email, role: action.role },
        });
      case 'revoke':
        return api.DELETE('/api/households/{id}/invitations/{invitationId}', {
          params: { path: action },
        });
    }
  })();
  checkResponse(result);
  return result.data;
}

/** Loads what the other modules show again: shared resources may now have a different household scope. */
export function invalidateOtherModules(client: QueryClient) {
  return client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'household' });
}

export function useHouseholdMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: mutateHousehold,
    onSuccess: async (_, action) => {
      if (action.kind === 'leave' || action.kind === 'delete') {
        // The caller's own doing: forget the membership first, so the reload does not report it.
        const key = householdQueryKeys.anyMe();
        await client.cancelQueries({ queryKey: key });
        client.setQueriesData<HouseholdState>(
          { queryKey: key },
          (state) => state && { household: null, myPersonId: state.myPersonId },
        );
      }
      await client.invalidateQueries({ queryKey: householdQueryKeys.all() });
      await invalidateOtherModules(client);
    },
  });
}
