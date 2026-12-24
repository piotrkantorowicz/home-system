import { closeOpenCalls, loadConversation, recentTurns, saveConversation } from './conversation';

import type { AssistantEntry, Conversation, PendingStatus } from './conversation';

import en from '@/shared/locales/en.json';
import pl from '@/shared/locales/pl.json';

function turn(n: number, size = 10): { history: unknown[]; entries: AssistantEntry[] } {
  return {
    history: [
      { role: 'user', contents: [{ $type: 'text', text: `q${String(n)}` }] },
      { role: 'assistant', contents: [{ $type: 'functionCall', name: 'list_wallets' }] },
      { role: 'tool', contents: [{ $type: 'functionResult', result: 'x'.repeat(size) }] },
      { role: 'assistant', contents: [{ $type: 'text', text: `a${String(n)}` }] },
    ],
    entries: [
      { role: 'user', text: `q${String(n)}` },
      { role: 'assistant', text: `a${String(n)}`, tools: [] },
    ],
  };
}

function conversationOf(...turns: ReturnType<typeof turn>[]): Conversation {
  return {
    history: turns.flatMap((t) => t.history),
    entries: turns.flatMap((t) => t.entries),
  };
}

describe('recentTurns', () => {
  it('drops the oldest turns whole, keeping entries for the same turns', () => {
    const one = turn(1);
    const turnSize = one.history.reduce<number>((n, m) => n + JSON.stringify(m).length, 0);

    const recent = recentTurns(conversationOf(one, turn(2), turn(3)), turnSize * 2);

    expect(recent.history).toEqual([...turn(2).history, ...turn(3).history]);
    expect(recent.entries.map((e) => e.text)).toEqual(['q2', 'a2', 'q3', 'a3']);
  });

  it('keeps the latest turn even when it alone is over the allowance', () => {
    const recent = recentTurns(conversationOf(turn(1), turn(2, 500)), 100);

    expect(recent.history).toEqual(turn(2, 500).history);
    expect(recent.entries.map((e) => e.text)).toEqual(['q2', 'a2']);
  });

  it('leaves a conversation that fits unchanged', () => {
    const conversation = conversationOf(turn(1), turn(2));

    expect(recentTurns(conversation, 1_000_000)).toEqual(conversation);
  });
});

describe('saveConversation', () => {
  it('stores only the turns the server would still read', () => {
    window.localStorage.clear();
    const turns = Array.from({ length: 30 }, (_, i) => turn(i, 5_000));

    saveConversation('alex', conversationOf(...turns));

    const stored = loadConversation('alex');
    expect(stored.entries.length).toBeLessThan(60);
    expect(stored.entries.at(-1)?.text).toBe('a29');
  });
});

function withCard(status: PendingStatus): Conversation {
  return {
    history: [],
    entries: [
      {
        role: 'assistant',
        text: '',
        tools: [],
        pending: { token: 't', name: 'create_wallet', arguments: {}, destructive: false, status },
      },
    ],
  };
}

describe('loadConversation', () => {
  it.each([
    ['running', 'unknown'],
    ['waiting', 'waiting'],
    ['confirmed', 'confirmed'],
    ['cancelled', 'cancelled'],
  ] as const)('loads a stored %s card as %s', (saved, loaded) => {
    window.localStorage.clear();
    saveConversation('alex', withCard(saved));

    expect(loadConversation('alex').entries).toEqual(withCard(loaded).entries);
  });
});

describe('closeOpenCalls', () => {
  const user = { role: 'user', contents: [{ $type: 'text', text: 'q' }] };
  const calls = {
    role: 'assistant',
    contents: [
      { $type: 'functionCall', callId: 'read', name: 'list_wallets' },
      { $type: 'functionCall', callId: 'write', name: 'create_wallet' },
    ],
  };
  const read = {
    role: 'tool',
    contents: [{ $type: 'functionResult', callId: 'read', result: '[]' }],
  };
  const reply = { role: 'assistant', contents: [{ $type: 'text', text: 'a' }] };

  it('answers the call without a result, after the results already there', () => {
    expect(closeOpenCalls([user, calls, read], 'unknown')).toEqual([
      user,
      calls,
      read,
      {
        role: 'tool',
        contents: [
          {
            $type: 'functionResult',
            callId: 'write',
            result: expect.stringContaining('may or may not') as string,
          },
        ],
      },
      { role: 'assistant', contents: [{ $type: 'text', text: 'Understood.' }] },
    ]);
  });

  it.each([
    ['cancelled', 'cancelled'],
    ['not_run', 'did not run'],
    ['failed', 'failed'],
    ['confirmed', 'may or may not'],
  ] as const)('tells the model what a %s card knows', (status, words) => {
    expect(JSON.stringify(closeOpenCalls([user, calls, read], status))).toContain(words);
  });

  it('leaves a history with every call answered unchanged', () => {
    const answered = {
      role: 'tool',
      contents: [{ $type: 'functionResult', callId: 'write', result: 'ok' }],
    };
    const history = [user, calls, read, answered, reply, { role: 'user' }];

    expect(closeOpenCalls(history, 'confirmed')).toEqual(history);
  });
});

describe('action texts', () => {
  it.each([
    'running',
    'confirmed',
    'failed',
    'not_run',
    'unknown',
    'cancelled',
  ] satisfies PendingStatus[])('has an English and a Polish text for %s', (status) => {
    expect(en.assistant).toHaveProperty(`action_${status}`);
    expect(pl.assistant).toHaveProperty(`action_${status}`);
  });
});
