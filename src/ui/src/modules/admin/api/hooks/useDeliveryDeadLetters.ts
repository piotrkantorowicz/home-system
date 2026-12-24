import { httpError } from '@shared/api/httpError';
import { useToast } from '@shared/context/ToastContext';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api } from '../client';
import { adminQueryKeys } from '../queryKeys';

import type { components } from '../generated/schema';

type DeadLetterDeliveryWire = components['schemas']['DeadLetterDeliveryDto'];

export interface Backlog {
  deadLettered: number;
  retrying: number;
}

export interface DeadLetterDelivery {
  deliveryId: string;
  userId: string;
  type: string;
  title: string;
  channel: string;
  attemptCount: number;
  lastAttemptAt: string | null;
  failureReason: string | null;
  /** The earlier delivery this one retried; set when an admin retried it before. */
  retryOf: string | null;
}

/** What the payload dialog shows: optional rendered text, then the raw JSON. */
export interface PayloadView {
  heading: string;
  text: string | null;
  json: string;
}

export interface Page<T> {
  items: T[];
  totalCount: number;
}

function toDelivery(d: DeadLetterDeliveryWire): DeadLetterDelivery {
  return {
    deliveryId: d.deliveryId,
    userId: d.userId,
    type: d.type,
    title: d.title,
    channel: d.channel,
    attemptCount: Number(d.attemptCount),
    lastAttemptAt: d.lastAttemptAt,
    failureReason: d.failureReason,
    retryOf: d.retryOf,
  };
}

export function deliveryBacklogOptions() {
  return queryOptions({
    queryKey: adminQueryKeys.deliveries.backlog(),
    queryFn: async (): Promise<Backlog> => {
      const { data, error, response } = await api.GET(
        '/api/admin/notifications/deliveries/summary',
      );
      if (error) throw httpError('Failed to load delivery backlog', response);
      return { deadLettered: Number(data.deadLettered), retrying: Number(data.retrying) };
    },
    staleTime: 30_000,
  });
}

export function deliveryDeadLettersOptions(params: { page: number; pageSize: number }) {
  return queryOptions({
    queryKey: adminQueryKeys.deliveries.deadLetters(params),
    queryFn: async (): Promise<Page<DeadLetterDelivery>> => {
      const { data, error, response } = await api.GET(
        '/api/admin/notifications/deliveries/dead-letters',
        {
          params: { query: params },
        },
      );
      if (error) throw httpError('Failed to load dead-lettered deliveries', response);
      return { items: data.items.map(toDelivery), totalCount: Number(data.totalCount) };
    },
  });
}

export function useRetryDelivery() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation('admin');

  return useMutation({
    mutationFn: async (id: string) => {
      const { response } = await api.POST('/api/admin/notifications/deliveries/{id}/retry', {
        params: { path: { id } },
      });
      if (!response.ok) throw new Error(`Retry failed: ${response.status.toString()}`);
    },
    onSuccess: () => {
      toast.success(t('retry_queued'));
    },
    onError: () => {
      toast.error(t('retry_failed'));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: adminQueryKeys.all() }),
  });
}

export function useRetryAllDeliveries() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation('admin');

  return useMutation({
    mutationFn: async (): Promise<number> => {
      const { data, error } = await api.POST('/api/admin/notifications/deliveries/retry-all');
      if (error) throw new Error('Retry all failed');
      return Number(data.retried);
    },
    onSuccess: (retried) => {
      toast.success(t('retry_all_queued', { count: retried }));
    },
    onError: () => {
      toast.error(t('retry_failed'));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: adminQueryKeys.all() }),
  });
}

/** A delivery's notification (title, body, payload); fetched only when an admin opens it, never cached. */
export function deliveryContentOptions(id: string) {
  return queryOptions({
    queryKey: adminQueryKeys.deliveries.content(id),
    queryFn: async (): Promise<PayloadView> => {
      const { data, error, response } = await api.GET(
        '/api/admin/notifications/deliveries/{id}/content',
        {
          params: { path: { id } },
        },
      );
      if (error || !data) throw httpError('Failed to load delivery content', response);
      return { heading: data.title, text: data.body, json: data.payload };
    },
    gcTime: 0,
  });
}
