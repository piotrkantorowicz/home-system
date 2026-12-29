const STORAGE_PREFIX = 'home-system-assistant:';

/** The server's history allowance (`Assistant:MaxHistoryTokens` 20 000 × ~4 characters per token). */
const MAX_STORED_HISTORY_CHARS = 80_000;

export interface ToolActivity {
  name: string;
  summary: string;
  /** `null` while the tool runs. */
  ok: boolean | null;
  /** Code for why it failed; missing on success and on a conversation stored before codes were sent. */
  reason?: string;
}

/**
 * What is known about a held write. `waiting` for the user; `running` from the moment Confirm is
 * sent until the server reports the tool's result; `not_run` when the server refused the request;
 * `unknown` when no result arrived, so the write may or may not have happened.
 */
export type PendingStatus =
  'waiting' | 'running' | 'confirmed' | 'failed' | 'not_run' | 'unknown' | 'cancelled';

/** What can happen to a saved value; each has a text under `assistant.loss`. */
export const LOSS_KINDS = ['cleared', 'deleted', 'voided', 'replaced', 'unreadable'] as const;

/**
 * Saved values a held write removes, read by the server when it was proposed: fields it clears, the
 * record it deletes or voids, or the values it replaces. `unreadable` when the server could not tell.
 */
export interface PendingLoss {
  kind: (typeof LOSS_KINDS)[number];
  values: Record<string, unknown>;
  /** What the same write does to other values, when that is of another kind. */
  also?: PendingLoss;
}

/** A write the server holds until the user confirms or cancels it on its card (design §6). */
export interface PendingAction {
  /** Signed by the server; Confirm and Cancel send it back unchanged. */
  token: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Names behind the ids in `arguments`; missing on a card stored before names were sent. */
  names?: Record<string, unknown>;
  /** Missing when nothing is removed, and on a card stored before it was sent. */
  loss?: PendingLoss;
  destructive: boolean;
  status: PendingStatus;
  /** The latest refusal while this card is waiting for a decision. */
  retryError?: string | undefined;
  /** Code for why the confirmed write failed. */
  reason?: string;
}

export type AssistantEntry =
  | { role: 'user'; text: string; image?: boolean; document?: string }
  | {
      role: 'assistant';
      text: string;
      tools: ToolActivity[];
      error?: string;
      pending?: PendingAction;
    };

/**
 * One user's conversation on this device (design §4). `history` is what the server's `history`
 * events returned, sent back verbatim on the next request; `entries` is what the panel shows.
 */
export interface Conversation {
  history: unknown[];
  entries: AssistantEntry[];
}

export const EMPTY_CONVERSATION: Conversation = { history: [], entries: [] };

export function loadConversation(subject: string): Conversation {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + subject);
    if (!raw) return EMPTY_CONVERSATION;
    const parsed = JSON.parse(raw) as Partial<Conversation>;
    return Array.isArray(parsed.history) && Array.isArray(parsed.entries)
      ? { history: parsed.history, entries: parsed.entries.map(interrupted) }
      : EMPTY_CONVERSATION;
  } catch {
    return EMPTY_CONVERSATION;
  }
}

// Stored as running: the page went away before the result arrived.
function interrupted(entry: AssistantEntry): AssistantEntry {
  return entry.role === 'assistant' && entry.pending?.status === 'running'
    ? { ...entry, pending: { ...entry.pending, status: 'unknown' } }
    : entry;
}

interface StoredMessage {
  role?: unknown;
  contents?: { $type?: unknown; callId?: unknown }[];
}

function callIds(message: unknown, type: 'functionCall' | 'functionResult'): unknown[] {
  return ((message as StoredMessage | null)?.contents ?? [])
    .filter((content) => content.$type === type)
    .map((content) => content.callId);
}

function isRole(message: unknown, role: string): boolean {
  return (message as StoredMessage | null | undefined)?.role === role;
}

// Read by the model, never shown.
function missingResult(status: PendingStatus | undefined): string {
  switch (status) {
    case 'cancelled':
      return 'The user cancelled this action; nothing was changed.';
    case 'not_run':
      return 'This action did not run; nothing was changed.';
    case 'failed':
      return 'This action failed.';
    default:
      return 'The result of this action is not available; it may or may not have changed data. Check the current data before proposing it again.';
  }
}

/**
 * Answers every tool call in `history` that has no result, which the model provider would reject
 * before a new user message. A held call stays open when its confirm or cancel turn never
 * delivered its history; `status` is what that card knows. The short assistant message closes the
 * turn, as in any finished one.
 */
export function closeOpenCalls(history: unknown[], status: PendingStatus | undefined): unknown[] {
  const answered = new Set(history.flatMap((message) => callIds(message, 'functionResult')));
  const closed: unknown[] = [];
  let open: unknown[] = [];
  history.forEach((message, i) => {
    closed.push(message);
    open = [...open, ...callIds(message, 'functionCall').filter((id) => !answered.has(id))];
    const next = history[i + 1];
    if (open.length === 0 || isRole(next, 'tool')) return;
    closed.push({
      role: 'tool',
      contents: open.map((callId) => ({
        $type: 'functionResult',
        callId,
        result: missingResult(status),
      })),
    });
    if (!isRole(next, 'assistant'))
      closed.push({ role: 'assistant', contents: [{ $type: 'text', text: 'Understood.' }] });
    open = [];
  });
  return closed;
}

/**
 * Keeps the newest turns whose history fits `maxChars` of JSON, cutting only before a user message
 * so a tool call is never separated from its result (as the server's `Recent` does). `entries` keep
 * the same number of user turns. At least the latest turn is kept.
 */
export function recentTurns(conversation: Conversation, maxChars: number): Conversation {
  const { history, entries } = conversation;
  let size = 0;
  let start = history.length;
  for (let i = history.length - 1; i >= 0; i--) {
    size += JSON.stringify(history[i]).length;
    const isTurnStart = (history[i] as { role?: unknown } | null)?.role === 'user';
    if (size > maxChars && start < history.length) break;
    if (isTurnStart) start = i;
  }

  const kept = history.slice(start);
  const turns = kept.filter((m) => (m as { role?: unknown } | null)?.role === 'user').length;
  let entryStart = entries.length;
  for (let seen = 0; entryStart > 0 && seen < Math.max(turns, 1);) {
    entryStart--;
    if (entries[entryStart]?.role === 'user') seen++;
  }
  return { history: kept, entries: entries.slice(entryStart) };
}

export function saveConversation(subject: string, conversation: Conversation): void {
  // Older turns are dropped by the server anyway, so storing them only fills the quota.
  for (const maxChars of [MAX_STORED_HISTORY_CHARS, MAX_STORED_HISTORY_CHARS / 2]) {
    try {
      const recent = recentTurns(conversation, maxChars);
      window.localStorage.setItem(STORAGE_PREFIX + subject, JSON.stringify(recent));
      return;
    } catch {
      // storage unavailable or full — retry once smaller, else it lives until reload
    }
  }
}

export function clearConversation(subject: string): void {
  try {
    window.localStorage.removeItem(STORAGE_PREFIX + subject);
  } catch {
    // storage unavailable — nothing was saved
  }
}

/** Sign-out: the next person on this device never sees, or sends to the model, this history. */
export function clearAllConversations(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(STORAGE_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // storage unavailable — nothing was saved
  }
}
