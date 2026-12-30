import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { assistantFetch } from './client';
import {
  clearConversation,
  closeOpenCalls,
  EMPTY_CONVERSATION,
  loadConversation,
  LOSS_KINDS,
  saveConversation,
} from './conversation';
import { readEvents } from './readEvents';

import type {
  AssistantEntry,
  Conversation,
  PendingAction,
  PendingLoss,
  PendingStatus,
  ToolActivity,
} from './conversation';
import type { AttachedDocument } from './readDocument';
import type { ServerEvent } from './readEvents';

type AssistantReply = Extract<AssistantEntry, { role: 'assistant' }>;

/** Files sent with one message; the server uses them for that turn only. */
export interface Attachments {
  image?: { mediaType: string; data: string };
  document?: AttachedDocument;
}

export interface AssistantChat {
  entries: AssistantEntry[];
  streaming: boolean;
  /** An action waits for Confirm or Cancel; the model cannot take a new message until it is decided. */
  waiting: boolean;
  send: (message: string, attachments?: Attachments) => Promise<void>;
  /** Confirms or cancels the action waiting on entry `index`. */
  decide: (index: number, confirm: boolean) => Promise<void>;
  clear: () => void;
}

function field(data: unknown, name: string): unknown {
  return typeof data === 'object' && data !== null
    ? (data as Record<string, unknown>)[name]
    : undefined;
}

function text(data: unknown, name: string): string {
  const value = field(data, name);
  return typeof value === 'string' ? value : '';
}

function applyEvent(reply: AssistantReply, event: ServerEvent): AssistantReply {
  switch (event.type) {
    case 'text':
      return { ...reply, text: reply.text + text(event.data, 'text') };
    case 'tool_call': {
      const tool: ToolActivity = {
        name: text(event.data, 'name'),
        summary: text(event.data, 'summary'),
        ok: null,
      };
      return { ...reply, tools: [...reply.tools, tool] };
    }
    case 'tool_result': {
      // The result belongs to the latest call of that tool still running.
      const name = text(event.data, 'name');
      let index = reply.tools.length - 1;
      while (index >= 0 && !(reply.tools[index]?.name === name && reply.tools[index]?.ok === null))
        index--;
      if (index === -1) return reply;
      const ok = field(event.data, 'ok') === true;
      const reason = text(event.data, 'reason');
      const result = { ok, ...(reason ? { reason } : {}) };
      return {
        ...reply,
        tools: reply.tools.map((t, i) => (i === index ? { ...t, ...result } : t)),
      };
    }
    case 'pending_action': {
      const args = field(event.data, 'arguments');
      const names = field(event.data, 'names');
      const loss = readLoss(field(event.data, 'loss'));
      const pending: PendingAction = {
        token: text(event.data, 'token'),
        name: text(event.data, 'name'),
        arguments:
          typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {},
        names:
          typeof names === 'object' && names !== null ? (names as Record<string, unknown>) : {},
        ...(loss ? { loss } : {}),
        destructive: field(event.data, 'destructive') === true,
        status: 'waiting',
      };
      return { ...reply, pending };
    }
    case 'error':
      return { ...reply, error: text(event.data, 'message') };
    default:
      return reply;
  }
}

function readLoss(data: unknown): PendingLoss | null {
  const sent = text(data, 'kind');
  if (!sent) return null;
  // A newer server may send a kind that this page does not know: then warn, instead of staying silent.
  const kind = LOSS_KINDS.find((known) => known === sent);
  if (!kind) return { kind: 'unreadable', values: {} };
  const values = field(data, 'values');
  const also = readLoss(field(data, 'also'));
  return {
    kind,
    values:
      typeof values === 'object' && values !== null ? (values as Record<string, unknown>) : {},
    ...(also ? { also } : {}),
  };
}

/** The card a Confirm or Cancel turn answers. */
interface Decision {
  index: number;
  status: 'running' | 'cancelled';
}

function withStatus(
  entries: AssistantEntry[],
  index: number,
  status: PendingStatus,
  reason: string,
  retryError: string | undefined,
): AssistantEntry[] {
  return entries.map((entry, i) =>
    i === index && entry.role === 'assistant' && entry.pending
      ? {
          ...entry,
          pending: { ...entry.pending, status, retryError, ...(reason ? { reason } : {}) },
        }
      : entry,
  );
}

/**
 * One user's assistant conversation: sends a message, streams the reply into the last entry and
 * keeps the whole conversation in browser storage under the user's auth subject (design §3.3, §4).
 */
export function useAssistantChat(subject: string): AssistantChat {
  const { t } = useTranslation();
  const [conversation, setConversation] = useState<Conversation>(() => loadConversation(subject));
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const waiting = conversation.entries.some(
    (entry) => entry.role === 'assistant' && entry.pending?.status === 'waiting',
  );

  // One request: `request` is the turn's body; `shown` are the entries placed before the new reply.
  async function runTurn(
    request: Record<string, unknown>,
    shown: AssistantEntry[],
    base: unknown[],
    decision?: Decision,
  ): Promise<void> {
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);

    let reply: AssistantReply = { role: 'assistant', text: '', tools: [] };
    let history = base;
    let status: PendingStatus | undefined = decision?.status;
    let reason = '';
    let retryError: string | undefined;
    const current = (): Conversation => ({
      history,
      entries: [
        ...(decision && status
          ? withStatus(shown, decision.index, status, reason, retryError)
          : shown),
        ...(retryError ? [] : [reply]),
      ],
    });
    const show = () => {
      setConversation(current());
    };
    show();
    // The decision is on disk before the server can act on it, so a reload never offers it again.
    if (decision) saveConversation(subject, current());

    try {
      const response = await assistantFetch('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...request,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          messages: base,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        // These responses leave the held token available for another attempt.
        const limited = response.status === 429;
        const limitReason = limited ? text(await response.json().catch(() => null), 'reason') : '';
        const limitKey =
          limitReason === 'request_rate' || limitReason === 'daily_budget'
            ? limitReason
            : 'limit_reached';
        if (decision && (limited || response.status === 401)) {
          const confirming = decision.status === 'running';
          status = 'waiting';
          if (!limited) {
            retryError = t(
              confirming ? 'assistant.confirm_signed_out' : 'assistant.cancel_signed_out',
            );
          } else if (limitReason === 'request_rate') {
            retryError = t('assistant.confirm_request_rate');
          } else {
            retryError = t(
              confirming ? 'assistant.confirm_limit_reached' : 'assistant.limit_reached',
            );
          }
        } else if (status === 'running') {
          // Other 4xx responses refused the action. After a server failure, the result is unknown.
          status = response.status >= 400 && response.status < 500 ? 'not_run' : 'unknown';
        } else {
          const error = t(
            limited
              ? `assistant.${limitKey}`
              : response.status === 400 && 'image' in request
                ? 'assistant.image_rejected'
                : response.status === 400 && 'document' in request
                  ? 'assistant.document_rejected'
                  : 'assistant.failed',
          );
          reply = { ...reply, error };
        }
      } else {
        for await (const event of readEvents(response.body)) {
          // Cleared while streaming: nothing more may reach the screen or storage.
          if (controller.signal.aborted) return;
          if (event.type === 'history') {
            const added = field(event.data, 'messages');
            if (Array.isArray(added)) history = [...history, ...(added as unknown[])];
          } else {
            reply = applyEvent(reply, event);
          }
          // The first result of a confirm turn is the held call's; later ones are the model's reads.
          if (status === 'running' && event.type === 'tool_result') {
            status = field(event.data, 'ok') === true ? 'confirmed' : 'failed';
            reason = text(event.data, 'reason');
            saveConversation(subject, current());
          }
          show();
        }
      }
    } catch {
      if (controller.signal.aborted) return;
      if (status !== 'running') reply = { ...reply, error: t('assistant.failed') };
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setStreaming(false);
      }
    }

    if (controller.signal.aborted) return;
    if (status === 'running') status = 'unknown';
    show();
    saveConversation(subject, current());
  }

  async function send(message: string, { image, document }: Attachments = {}): Promise<void> {
    const trimmed = message.trim();
    if (!trimmed || streaming || waiting) return;
    // Files go to the server once; the conversation keeps only that they were attached.
    const user: AssistantEntry = {
      role: 'user',
      text: trimmed,
      ...(image ? { image: true } : {}),
      ...(document ? { document: document.name } : {}),
    };
    const lastDecided = conversation.entries.findLast(
      (entry) => entry.role === 'assistant' && entry.pending,
    );
    await runTurn(
      {
        message: trimmed,
        ...(image ? { image: { mediaType: image.mediaType, data: image.data } } : {}),
        ...(document ? { document } : {}),
      },
      [...conversation.entries, user],
      closeOpenCalls(
        conversation.history,
        lastDecided?.role === 'assistant' ? lastDecided.pending?.status : undefined,
      ),
    );
  }

  async function decide(index: number, confirm: boolean): Promise<void> {
    const entry = conversation.entries[index];
    if (streaming || entry?.role !== 'assistant' || entry.pending?.status !== 'waiting') return;

    await runTurn(
      confirm ? { confirm: entry.pending.token } : { cancel: entry.pending.token },
      conversation.entries,
      conversation.history,
      { index, status: confirm ? 'running' : 'cancelled' },
    );
  }

  function clear(): void {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setConversation(EMPTY_CONVERSATION);
    clearConversation(subject);
  }

  return { entries: conversation.entries, streaming, waiting, send, decide, clear };
}
