import { useAssistantStatus } from '@shared/assistant/assistantStatus';
import { PhotoError, readReceipt } from '@shared/assistant/readReceipt';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { errorStatus } from '../api/client';

import type { Receipt } from '@shared/assistant/readReceipt';

/** Reads a receipt photo for the expense form. */
export function useReceiptScan() {
  const { t } = useTranslation('budget');
  const { t: shared } = useTranslation();
  const { data: status } = useAssistantStatus();
  const request = useRef<AbortController | null>(null);
  const { mutate, reset, isPending, error } = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ photo, signal }: { photo: File; signal: AbortSignal }) =>
      readReceipt(photo, signal),
  });

  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );

  return {
    /** False while the assistant is off or its model takes no photos. */
    available: status?.images === true,
    isPending,
    error: !error
      ? null
      : error instanceof PhotoError
        ? shared(`assistant.image_${error.reason}`)
        : errorStatus(error) === 429
          ? shared('assistant.limit_reached')
          : t('scan_failed'),
    scan: (photo: File, onRead: (receipt: Receipt) => void) => {
      request.current?.abort();
      request.current = new AbortController();
      mutate({ photo, signal: request.current.signal }, { onSuccess: onRead });
    },
    /** Drops a reading that is under way; its answer is never used. */
    cancel: () => {
      request.current?.abort();
      reset();
    },
  };
}
