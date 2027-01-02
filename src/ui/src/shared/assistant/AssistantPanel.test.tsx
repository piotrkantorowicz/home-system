import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';

import { AssistantPanel, OPEN_ASSISTANT_EVENT } from './AssistantPanel';

import type * as DownscaleModule from './downscaleImage';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const unloadHandlers = vi.hoisted(() => new Set<() => void>());

vi.mock('@shared/auth/userManager', () => ({
  userManager: {
    events: {
      addUserUnloaded: (h: () => void) => unloadHandlers.add(h),
      removeUserUnloaded: (h: () => void) => unloadHandlers.delete(h),
    },
  },
}));
// jsdom has no canvas or createImageBitmap; downscaling itself is browser work, the panel flow is tested here.
const downscale = vi.hoisted(() => vi.fn());
vi.mock('./downscaleImage', async (importOriginal) => ({
  ...(await importOriginal<typeof DownscaleModule>()),
  downscaleImage: downscale,
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050/api/assistant';
const encoder = new TextEncoder();

function sse(type: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}

function eventStream(...chunks: Uint8Array[]): HttpResponse<ReadableStream> {
  return new HttpResponse(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
}

function renderPanel(subject = 'alex', client = new QueryClient()) {
  return render(<AssistantPanel subject={subject} />, { wrapper: createWrapper(client) });
}

// The panel opens as soon as the status query has answered.
async function openPanel() {
  act(() => {
    window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT));
  });
  return screen.findByRole('dialog', { name: 'Assistant' });
}

/** A response the test feeds event by event, and can break like a dropped connection. */
function controlledStream() {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const response = new HttpResponse(
    new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );
  return {
    response,
    push: (...chunks: Uint8Array[]) => {
      act(() => {
        for (const chunk of chunks) controller?.enqueue(chunk);
      });
    },
    close: () => {
      act(() => {
        controller?.close();
      });
    },
    drop: () => {
      act(() => {
        controller?.error(new TypeError('network error'));
      });
    },
  };
}

const HELD_CALL = sse('tool_call', { name: 'create_wallet', summary: 'name: Savings' });
const HELD_OK = sse('tool_result', { name: 'create_wallet', ok: true });

const stored = () => window.localStorage.getItem('home-system-assistant:alex') ?? '';

async function ask(text: string) {
  await userEvent.type(screen.getByRole('textbox', { name: 'Message to the assistant' }), text);
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
}

beforeAll(() => {
  initI18n([]);
});

beforeEach(() => {
  window.localStorage.clear();
  server.use(http.get(BASE, () => HttpResponse.json({ provider: 'Anthropic' })));
});

describe('AssistantPanel', () => {
  it('renders the streamed answer as it arrives, with a line per tool call', async () => {
    let push: (chunk: Uint8Array) => void = () => undefined;
    let finish: () => void = () => undefined;
    server.use(
      http.post(
        `${BASE}/messages`,
        () =>
          new HttpResponse(
            new ReadableStream({
              start(controller) {
                push = (chunk) => {
                  controller.enqueue(chunk);
                };
                finish = () => {
                  controller.close();
                };
              },
            }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          ),
      ),
    );
    renderPanel();
    await openPanel();

    await ask('What wallets do I have?');
    act(() => {
      push(sse('tool_call', { name: 'list_wallets', summary: '' }));
      push(sse('tool_result', { name: 'list_wallets', ok: true }));
      push(sse('text', { text: 'You have ' }));
    });

    expect(await screen.findByText('You have')).toBeInTheDocument();
    expect(screen.getByText('List wallets')).toBeVisible();
    expect(screen.getByLabelText('Done')).toBeInTheDocument();

    act(() => {
      push(sse('text', { text: 'one wallet.' }));
      push(sse('done', {}));
      finish();
    });

    expect(await screen.findByText('You have one wallet.')).toBeInTheDocument();
  });

  it('sends the stored history and time zone with the next message', async () => {
    let body: unknown;
    server.use(
      http.post(`${BASE}/messages`, async ({ request }) => {
        body = await request.json();
        return eventStream(
          sse('text', { text: 'Hi' }),
          sse('history', { messages: [{ role: 'user' }, { role: 'assistant' }] }),
          sse('done', {}),
        );
      }),
    );
    renderPanel();
    await openPanel();

    await ask('Hello');
    await screen.findByText('Hi');
    await ask('Again');

    await vi.waitFor(() => {
      expect(body).toMatchObject({
        message: 'Again',
        messages: [{ role: 'user' }, { role: 'assistant' }],
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    });
  });

  it('restores the conversation after a reload and clear removes it', async () => {
    server.use(
      http.post(`${BASE}/messages`, () =>
        eventStream(sse('text', { text: 'Stored answer' }), sse('done', {})),
      ),
    );
    const first = renderPanel();
    await openPanel();
    await ask('Remember me');
    await screen.findByText('Stored answer');
    first.unmount();

    renderPanel();
    await openPanel();
    expect(screen.getByText('Remember me')).toBeInTheDocument();
    expect(screen.getByText('Stored answer')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));

    expect(screen.queryByText('Stored answer')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('home-system-assistant:alex')).toBeNull();
  });

  it.each([
    ['request_rate', 'Too many assistant requests. Wait a minute and try again.'],
    [
      'daily_budget',
      'You have used today’s assistant allowance. Try again when it resets tomorrow.',
    ],
    ['unknown', 'You have reached the assistant limit. Try again later.'],
  ])('shows a readable message for limit reason %s', async (reason, error) => {
    server.use(
      http.post(`${BASE}/messages`, () =>
        HttpResponse.json({ reason, detail: 'Server detail' }, { status: 429 }),
      ),
    );
    renderPanel();
    await openPanel();

    await ask('Hi');

    expect(await screen.findByRole('alert')).toHaveTextContent(error);
  });

  it('starts empty for the next user after sign-out', async () => {
    server.use(
      http.post(`${BASE}/messages`, () =>
        eventStream(sse('text', { text: 'Private answer' }), sse('done', {})),
      ),
    );
    const first = renderPanel('user-a');
    await openPanel();
    await ask('My secret');
    await screen.findByText('Private answer');

    act(() => {
      for (const handler of unloadHandlers) handler();
    });
    first.unmount();
    renderPanel('user-b');
    await openPanel();

    expect(screen.getByText('Ask about your meals, budget or investments.')).toBeInTheDocument();
    expect(window.localStorage.getItem('home-system-assistant:user-a')).toBeNull();
  });

  describe('tool lines', () => {
    afterEach(async () => {
      await i18n.changeLanguage('en');
    });

    async function answerWith(...events: Uint8Array[]) {
      server.use(http.post(`${BASE}/messages`, () => eventStream(...events, sse('done', {}))));
      renderPanel();
      await openPanel();
      await userEvent.type(screen.getByRole('textbox'), 'Go');
      await userEvent.keyboard('{Enter}');
    }

    it('keeps the technical details behind a row that opens on request', async () => {
      await answerWith(
        sse('tool_call', { name: 'preview_plan_import', summary: 'plan: { "products": [' }),
        sse('tool_result', { name: 'preview_plan_import', ok: true }),
      );

      const name = await screen.findByText('Preview a meal plan import');
      const details = screen.getByText(/"products"/);
      expect(details).not.toBeVisible();

      await userEvent.click(name);

      expect(details).toBeVisible();
      expect(details.parentElement).toHaveTextContent('preview_plan_import');
    });

    it.each([
      ['en', 'List wallets', 'The item was not found.'],
      ['pl', 'Lista portfeli', 'Nie znaleziono tej pozycji.'],
    ])('says in %s why a step failed', async (lng, name, reason) => {
      await answerWith(
        sse('tool_call', { name: 'list_wallets', summary: '' }),
        sse('tool_result', { name: 'list_wallets', ok: false, reason: 'not_found' }),
      );
      await screen.findByRole('img', { name: 'Failed' });

      await act(() => i18n.changeLanguage(lng));

      expect(await screen.findByText(reason)).toBeVisible();
      expect(screen.getByText(name)).toBeVisible();
    });

    it('names a tool it does not know as another action', async () => {
      await answerWith(sse('tool_call', { name: 'brand_new_tool', summary: '' }));

      expect(await screen.findByText('Other action')).toBeVisible();
      expect(screen.getByText('brand_new_tool')).not.toBeVisible();
    });

    it('gives a general reason for a failure stored before reasons were sent', async () => {
      window.localStorage.setItem(
        'home-system-assistant:alex',
        JSON.stringify({
          history: [],
          entries: [
            {
              role: 'assistant',
              text: '',
              tools: [{ name: 'list_wallets', summary: '', ok: false }],
            },
          ],
        }),
      );
      renderPanel();
      await openPanel();

      expect(screen.getByText('Something went wrong.')).toBeVisible();
    });
  });

  describe('pending actions', () => {
    const held = {
      token: 'signed-token',
      name: 'create_wallet',
      summary: 'name: Savings',
      arguments: { name: 'Savings', currency: 'PLN', operationKey: 'op-key-123' },
      destructive: false,
    };

    function holdThenAnswer(bodies: unknown[]) {
      server.use(
        http.post(`${BASE}/messages`, async ({ request }) => {
          bodies.push(await request.json());
          return bodies.length === 1
            ? eventStream(
                sse('pending_action', held),
                sse('history', { messages: [{ role: 'user' }, { role: 'assistant' }] }),
                sse('done', {}),
              )
            : eventStream(
                // A confirm always reports the held tool first; a cancel reports none.
                ...('confirm' in (bodies.at(-1) as object) ? [HELD_CALL, HELD_OK] : []),
                sse('text', { text: 'Done, the wallet exists.' }),
                sse('done', {}),
              );
        }),
      );
    }

    it('shows the held arguments on a card and blocks new messages until decided', async () => {
      holdThenAnswer([]);
      renderPanel();
      await openPanel();

      await ask('Create a wallet');

      const card = await screen.findByRole('region', { name: 'Confirm this change' });
      expect(card).toHaveTextContent('Add a wallet');
      expect(card).not.toHaveTextContent('create_wallet');
      expect(card).toHaveTextContent('Savings');
      expect(card).toHaveTextContent('PLN');
      expect(card).not.toHaveTextContent('op-key-123');
      expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toBeDisabled();
    });

    it('confirm sends only the token with the history and shows the follow-up', async () => {
      const bodies: unknown[] = [];
      holdThenAnswer(bodies);
      renderPanel();
      await openPanel();
      await ask('Create a wallet');

      await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));

      expect(await screen.findByText('Done, the wallet exists.')).toBeInTheDocument();
      expect(screen.getByText('Confirmed')).toBeInTheDocument();
      expect(bodies[1]).toEqual({
        confirm: 'signed-token',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        messages: [{ role: 'user' }, { role: 'assistant' }],
      });
      expect(screen.getByRole('textbox', { name: 'Message to the assistant' })).toBeEnabled();
    });

    it('cancel sends the token as a cancel', async () => {
      const bodies: unknown[] = [];
      holdThenAnswer(bodies);
      renderPanel();
      await openPanel();
      await ask('Create a wallet');

      await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

      expect(await screen.findByText('Cancelled')).toBeInTheDocument();
      expect(bodies[1]).toMatchObject({ cancel: 'signed-token' });
    });

    /** The held turn, then `answer` for every later request. */
    function holdThen(answer: () => Response, bodies: unknown[] = []) {
      server.use(
        http.post(`${BASE}/messages`, async ({ request }) => {
          bodies.push(await request.json());
          return bodies.length === 1
            ? eventStream(
                sse('pending_action', held),
                sse('history', {
                  messages: [
                    { role: 'user', contents: [{ $type: 'text', text: 'Create a wallet' }] },
                    {
                      role: 'assistant',
                      contents: [{ $type: 'functionCall', callId: 'call-1', name: held.name }],
                    },
                  ],
                }),
                sse('done', {}),
              )
            : answer();
        }),
      );
    }

    async function confirmHeld() {
      const view = renderPanel();
      await openPanel();
      await ask('Create a wallet');
      await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
      return view;
    }

    const card = () => screen.getByRole('region', { name: 'Confirm this change' });
    const message = () => screen.getByRole('textbox', { name: 'Message to the assistant' });

    it('replaces the error on a refused cancellation and clears it after a retry succeeds', async () => {
      const bodies: unknown[] = [];
      holdThen(() => {
        if (bodies.length === 2) return new HttpResponse(null, { status: 429 });
        if (bodies.length === 3) return new HttpResponse(null, { status: 401 });
        return eventStream(sse('done', {}));
      }, bodies);
      renderPanel();
      await openPanel();
      await ask('Create a wallet');

      await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
      expect(await within(card()).findByRole('alert')).toHaveTextContent(
        'You have reached the assistant limit. Try again later.',
      );
      expect(stored()).toContain('"status":"waiting"');

      await userEvent.click(within(card()).getByRole('button', { name: 'Cancel' }));
      expect(await within(card()).findByRole('alert')).toHaveTextContent(
        'Your sign-in has expired. Sign in and try cancelling again.',
      );
      expect(screen.getAllByRole('alert')).toHaveLength(1);

      await userEvent.click(within(card()).getByRole('button', { name: 'Cancel' }));
      await vi.waitFor(() => {
        expect(bodies).toHaveLength(4);
      });
      expect(bodies.slice(1)).toMatchObject([
        { cancel: 'signed-token' },
        { cancel: 'signed-token' },
        { cancel: 'signed-token' },
      ]);
      expect(await within(card()).findByText('Cancelled')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('stores the decision before the request is sent', async () => {
      let atRequest = '';
      holdThen(() => {
        atRequest = stored();
        return eventStream(HELD_CALL, HELD_OK, sse('done', {}));
      });

      await confirmHeld();

      await vi.waitFor(() => {
        expect(atRequest).toContain('"status":"running"');
      });
    });

    it('says Confirmed only after the server reports success, and stores it at once', async () => {
      const stream = controlledStream();
      holdThen(() => stream.response);
      await confirmHeld();

      expect(await within(card()).findByText('Running…')).toBeInTheDocument();
      stream.push(HELD_CALL);
      expect(await screen.findByLabelText('Running')).toBeInTheDocument();
      expect(screen.queryByText('Confirmed')).not.toBeInTheDocument();

      stream.push(HELD_OK);

      expect(await within(card()).findByText('Confirmed')).toBeInTheDocument();
      // The stream is still open: the outcome is already in storage.
      expect(stored()).toContain('"status":"confirmed"');
      stream.close();
    });

    it('shows a failed tool as failed', async () => {
      holdThen(() =>
        eventStream(
          HELD_CALL,
          sse('tool_result', { name: 'create_wallet', ok: false, reason: 'conflict' }),
          sse('text', { text: 'The name is taken.' }),
          sse('done', {}),
        ),
      );
      await confirmHeld();

      expect(await screen.findByText('The name is taken.')).toBeInTheDocument();
      expect(within(card()).getByText('The change failed.')).toBeInTheDocument();
      expect(
        within(card()).getByText('It clashes with what is already saved.'),
      ).toBeInTheDocument();
      expect(stored()).toContain('"reason":"conflict"');
      expect(screen.queryByText('Confirmed')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
    });

    it('keeps the outcome of the held call when a later read fails', async () => {
      holdThen(() =>
        eventStream(
          HELD_CALL,
          HELD_OK,
          sse('tool_call', { name: 'list_wallets', summary: '' }),
          sse('tool_result', { name: 'list_wallets', ok: false }),
          sse('done', {}),
        ),
      );
      await confirmHeld();

      expect(await within(card()).findByText('Confirmed')).toBeInTheDocument();
      expect(screen.getByLabelText('Failed')).toBeInTheDocument();
    });

    it.each([
      [429, 'You have reached the assistant limit, so the change did not run.'],
      [401, 'Your sign-in has expired, so the change did not run.'],
    ])('lets a change refused with %i be confirmed again', async (status, error) => {
      const bodies: unknown[] = [];
      holdThen(
        () =>
          bodies.length === 2
            ? new HttpResponse(null, { status })
            : eventStream(HELD_CALL, HELD_OK, sse('done', {})),
        bodies,
      );
      await confirmHeld();

      expect(await within(card()).findByRole('alert')).toHaveTextContent(error);
      expect(stored()).toContain('"status":"waiting"');

      await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

      expect(await within(card()).findByText('Confirmed')).toBeInTheDocument();
      expect(bodies[2]).toMatchObject({ confirm: 'signed-token' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it.each([
      ['Confirm', 'confirm', 'Confirmed'],
      ['Cancel', 'cancel', 'Cancelled'],
    ])(
      'replaces the warning on repeated %s refusals at the minute limit',
      async (button, decision, outcome) => {
        const bodies: unknown[] = [];
        const error =
          'Too many assistant requests. The change did not run. Wait a minute and try again if the card is still valid.';
        holdThen(
          () =>
            bodies.length <= 4
              ? HttpResponse.json(
                  { reason: 'request_rate', detail: 'Server detail' },
                  { status: 429 },
                )
              : decision === 'confirm'
                ? eventStream(HELD_CALL, HELD_OK, sse('done', {}))
                : eventStream(sse('done', {})),
          bodies,
        );
        renderPanel();
        await openPanel();
        await ask('Create a wallet');

        for (let attempt = 0; attempt < 3; attempt++) {
          await userEvent.click(await screen.findByRole('button', { name: button }));
          expect(await within(card()).findByRole('alert')).toHaveTextContent(error);
          expect(screen.getAllByRole('alert')).toHaveLength(1);
          expect(stored()).toContain('"status":"waiting"');
        }

        await userEvent.click(screen.getByRole('button', { name: button }));
        await vi.waitFor(() => {
          expect(bodies).toHaveLength(5);
        });
        expect(bodies[4]).toMatchObject({ [decision]: 'signed-token' });
        expect(await within(card()).findByText(outcome)).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      },
    );

    it('says an expired action did not run and does not offer Confirm', async () => {
      holdThen(() =>
        HttpResponse.json(
          { errors: { confirm: ['The pending action has expired; ask the assistant again.'] } },
          { status: 400 },
        ),
      );
      await confirmHeld();

      expect(
        await within(card()).findByText(
          'Not run: the server did not accept it. Ask the assistant again.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(message()).toBeEnabled();
    });

    const UNKNOWN = 'Result unknown. Check your data before you ask for this change again.';

    it.each([
      ['the request fails', () => HttpResponse.error()],
      ['the server answers 500', () => new HttpResponse(null, { status: 500 })],
      [
        'the tool throws',
        () => eventStream(HELD_CALL, sse('error', { message: 'Unavailable.' }), sse('done', {})),
      ],
    ])('says the result is unknown when %s', async (_, answer) => {
      holdThen(answer);
      await confirmHeld();

      expect(await within(card()).findByText(UNKNOWN)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Running')).not.toBeInTheDocument();
      expect(message()).toBeEnabled();
    });

    it('says the result is unknown when the connection drops mid-stream', async () => {
      const stream = controlledStream();
      holdThen(() => stream.response);
      await confirmHeld();
      stream.push(HELD_CALL);
      await screen.findByLabelText('Running');

      stream.drop();

      expect(await within(card()).findByText(UNKNOWN)).toBeInTheDocument();
      expect(screen.getByLabelText('Result unknown')).toBeInTheDocument();
      expect(stored()).toContain('"status":"unknown"');
    });

    it('stays usable after a reload while the action runs, with a history the model accepts', async () => {
      const bodies: unknown[] = [];
      const stream = controlledStream();
      holdThen(
        () =>
          bodies.length === 2
            ? stream.response
            : eventStream(sse('text', { text: 'Checked.' }), sse('done', {})),
        bodies,
      );
      const first = await confirmHeld();
      await within(card()).findByText('Running…');
      await vi.waitFor(() => {
        expect(bodies).toHaveLength(2);
      });
      first.unmount();

      renderPanel();
      await openPanel();

      expect(within(card()).getByText(UNKNOWN)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
      await ask('Did it work?');
      expect(await screen.findByText('Checked.')).toBeInTheDocument();
      expect(bodies[2]).toMatchObject({
        messages: [
          { role: 'user' },
          { role: 'assistant' },
          { role: 'tool', contents: [{ $type: 'functionResult', callId: 'call-1' }] },
          { role: 'assistant' },
        ],
      });
    });

    it('keeps a cancel cancelled when its request fails', async () => {
      holdThen(() => HttpResponse.error());
      renderPanel();
      await openPanel();
      await ask('Create a wallet');

      await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(within(card()).getByText('Cancelled')).toBeInTheDocument();
    });

    it('does not store the conversation again after clear while the action runs', async () => {
      const stream = controlledStream();
      holdThen(() => stream.response);
      await confirmHeld();
      await within(card()).findByText('Running…');

      await userEvent.click(screen.getByRole('button', { name: 'Clear conversation' }));
      // Clear aborts the request; give the interrupted turn time to end.
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(window.localStorage.getItem('home-system-assistant:alex')).toBeNull();
      expect(screen.queryByText('Confirmed')).not.toBeInTheDocument();
    });

    it('shows an import’s rows as a table without the matching keys', async () => {
      server.use(
        http.post(`${BASE}/messages`, () =>
          eventStream(
            sse('pending_action', {
              ...held,
              name: 'execute_expense_import',
              arguments: {
                rows: [
                  {
                    sourceKey: 'source-key-1',
                    amount: '29.38',
                    occurredOn: '2026-10-21',
                    category: 'Groceries',
                    merchantKey: 'merchant-key-1',
                  },
                ],
              },
            }),
            sse('done', {}),
          ),
        ),
      );
      renderPanel();
      await openPanel();

      await ask('Import them');

      const card = await screen.findByRole('region', { name: 'Confirm this change' });
      expect(within(card).getByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
      expect(within(card).getByRole('cell', { name: 'Groceries' })).toBeInTheDocument();
      expect(card).not.toHaveTextContent('source-key-1');
      expect(card).not.toHaveTextContent('merchant-key-1');
    });

    async function holdRows(tool: string, args: object, names?: object) {
      server.use(
        http.post(`${BASE}/messages`, () =>
          eventStream(
            sse('pending_action', { ...held, name: tool, arguments: args, names }),
            sse('done', {}),
          ),
        ),
      );
      renderPanel();
      await openPanel();
      await ask('Do it');
      return screen.findByRole('region', { name: 'Confirm this change' });
    }
    const cells = (card: HTMLElement) =>
      within(card)
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole('cell')
            .map((cell) => cell.textContent),
        );

    describe('in Polish', () => {
      afterEach(async () => {
        await act(() => i18n.changeLanguage('en'));
      });

      it('translates a fixed code, but not a name that reads the same', async () => {
        const card = await holdRows('create_wallet', { name: 'Shared', visibility: 'Shared' });

        await act(() => i18n.changeLanguage('pl'));

        const values = within(card)
          .getAllByRole('definition')
          .map((value) => value.textContent);
        expect(values).toEqual(['Shared', 'Wspólny dla gospodarstwa']);
      });

      it('translates codes in the cells of a table, but not a description', async () => {
        const card = await holdRows('execute_expense_import', {
          rows: [
            { description: 'Health', category: 'Health', fundingSource: 'Individual' },
            { description: 'Cat food', category: 'Pets', fundingSource: 'HouseholdFunds' },
          ],
        });

        await act(() => i18n.changeLanguage('pl'));

        expect(cells(card)).toEqual([
          ['Health', 'Zdrowie', 'Własne pieniądze osoby'],
          ['Cat food', 'Pets', 'Wspólne środki domu'],
        ]);
      });

      it('translates a code inside a nested value', async () => {
        const card = await holdRows('create_expense', { plan: { category: 'Health' } });

        await act(() => i18n.changeLanguage('pl'));

        expect(card).toHaveTextContent('Kategoria: Zdrowie');
      });
    });

    it('shows a nested plan as readable lines, not as JSON', async () => {
      const card = await holdRows('execute_plan_import', {
        plan: {
          products: [{ name: 'Oats', fiberPer100g: null }],
          recipes: [{ name: 'Porridge', ingredients: [{ product: 'Oats', amount: 80 }] }],
          schedule: [],
        },
        appendToOccupiedSlots: false,
      });

      expect(card).toHaveTextContent('Import a meal plan');
      expect(card).toHaveTextContent('Porridge');
      expect(card).toHaveTextContent('80');
      expect(card).toHaveTextContent('none');
      expect(card.textContent).not.toMatch(/[{}[\]"]/);
      expect(card).toHaveTextContent('Fibre per 100 g (g): not set');
    });

    it.each([
      ['en', 'not set'],
      ['pl', 'nie podano'],
    ])('does not claim in %s that an argument sent as null is none', async (lng, notSet) => {
      const card = await holdRows('create_product', { name: 'Oats', visibility: null, tags: [] });

      onTestFinished(async () => {
        await i18n.changeLanguage('en');
      });
      await act(() => i18n.changeLanguage(lng));

      expect(within(card).getByText(notSet)).toBeInTheDocument();
      expect(within(card).getByText(lng === 'en' ? 'none' : 'brak')).toBeInTheDocument();
    });

    describe('what the write removes', () => {
      async function holdLoss(loss: unknown) {
        server.use(
          http.post(`${BASE}/messages`, () =>
            eventStream(
              sse('pending_action', {
                ...held,
                name: 'set_goals',
                arguments: { dailyCalorieTarget: 2000 },
                loss,
              }),
              sse('done', {}),
            ),
          ),
        );
        renderPanel();
        await openPanel();
        await ask('Set 2000 kcal');
        return screen.findByRole('region', { name: 'Confirm this change' });
      }

      it.each([
        ['cleared', 'en', 'These saved values will be cleared:', 'Protein (g)'],
        ['cleared', 'pl', 'Te zapisane wartości zostaną usunięte:', 'Białko (g)'],
        ['deleted', 'en', 'This will be deleted and cannot be restored:', 'Protein (g)'],
        ['deleted', 'pl', 'To zostanie usunięte i nie da się tego przywrócić:', 'Białko (g)'],
        ['voided', 'en', /^This will be voided\. It stops counting/, 'Protein (g)'],
        ['voided', 'pl', /^To zostanie unieważnione\. Przestanie się liczyć/, 'Białko (g)'],
        ['replaced', 'en', 'These saved values will be replaced:', 'Protein (g)'],
        ['replaced', 'pl', 'Te zapisane wartości zostaną zastąpione:', 'Białko (g)'],
      ])('lists %s values in %s', async (kind, lng, heading, label) => {
        const card = await holdLoss({
          kind,
          values: { proteinGrams: 120, ingredients: ['Milk 300 ml', 'Oats 80 g'] },
        });
        onTestFinished(async () => {
          await i18n.changeLanguage('en');
        });
        await act(() => i18n.changeLanguage(lng));

        expect(within(card).getByText(heading)).toBeVisible();
        expect(within(card).getByText(label)).toBeVisible();
        expect(within(card).getByText('120')).toBeVisible();
        expect(within(card).getByText('Milk 300 ml, Oats 80 g')).toBeVisible();
      });

      it.each([
        ['en', /could not be read/],
        ['pl', /Nie udało się odczytać/],
      ])('says in %s when the saved values could not be read', async (lng, message) => {
        const card = await holdLoss({ kind: 'unreadable', values: {} });
        onTestFinished(async () => {
          await i18n.changeLanguage('en');
        });
        await act(() => i18n.changeLanguage(lng));

        expect(within(card).getByText(message)).toBeVisible();
      });

      it('translates a fixed code among the values, but not a note that reads the same', async () => {
        const card = await holdLoss({
          kind: 'deleted',
          values: { direction: 'Deposit', note: 'Deposit' },
        });
        onTestFinished(async () => {
          await i18n.changeLanguage('en');
        });
        await act(() => i18n.changeLanguage('pl'));

        expect(within(card).getByText('Wpłata')).toBeVisible();
        expect(within(card).getByText('Deposit')).toBeVisible();
      });

      it('names the wallets of a check-in, and the state of a meal, in the language', async () => {
        const card = await holdLoss({
          kind: 'replaced',
          values: { status: 'Done', entries: [{ walletId: 'Broker', amount: '100.00 PLN' }] },
        });
        onTestFinished(async () => {
          await i18n.changeLanguage('en');
        });
        await act(() => i18n.changeLanguage('pl'));

        expect(within(card).getByText('Zjedzony zgodnie z planem')).toBeVisible();
        expect(within(card).getByText('Broker')).toBeVisible();
        expect(within(card).getByText('100.00 PLN')).toBeVisible();
      });

      it.each([
        ['en', 'These saved values will be cleared:', 'These saved values will be replaced:'],
        [
          'pl',
          'Te zapisane wartości zostaną usunięte:',
          'Te zapisane wartości zostaną zastąpione:',
        ],
      ])('lists what is cleared and what is replaced in %s', async (lng, cleared, replaced) => {
        const card = await holdLoss({
          kind: 'cleared',
          values: { ingredients: ['Milk 300 ml'] },
          also: { kind: 'replaced', values: { ingredients: ['Oats 80 g'] } },
        });
        onTestFinished(async () => {
          await i18n.changeLanguage('en');
        });
        await act(() => i18n.changeLanguage(lng));

        const block = (heading: string) => within(card).getByText(heading).parentElement;
        expect(block(cleared)).toHaveTextContent('Milk 300 ml');
        expect(block(cleared)).not.toHaveTextContent('Oats 80 g');
        expect(block(replaced)).toHaveTextContent('Oats 80 g');
      });

      it.each([
        ['en', 'Planned for'],
        ['pl', 'Dla kogo'],
      ])('says in %s whose meal is deleted', async (lng, label) => {
        const card = await holdLoss({ kind: 'deleted', values: { personId: 'Ann' } });
        onTestFinished(async () => {
          await i18n.changeLanguage('en');
        });
        await act(() => i18n.changeLanguage(lng));

        expect(within(card).getByText(label)).toBeVisible();
        expect(within(card).getByText('Ann')).toBeVisible();
      });

      it('says it no longer once the change is cancelled', async () => {
        const card = await holdLoss({ kind: 'deleted', values: { amount: '250.00 PLN' } });
        expect(within(card).getByText('250.00 PLN')).toBeVisible();

        await userEvent.click(within(card).getByRole('button', { name: 'Cancel' }));

        expect(await within(card).findByText('Cancelled')).toBeVisible();
        expect(within(card).queryByText(/will be deleted/)).not.toBeInTheDocument();
        expect(within(card).queryByText('250.00 PLN')).not.toBeInTheDocument();
      });

      it.each([[null], [undefined]])('adds nothing to the card for %j', async (loss) => {
        const card = await holdLoss(loss);

        expect(within(card).getAllByRole('term')).toHaveLength(1);
        expect(card).not.toHaveTextContent(/cleared|deleted|could not be read/);
      });

      it('warns about a kind it does not know, which a newer server may send', async () => {
        const card = await holdLoss({ kind: 'something_new', values: { a: 1 } });

        expect(within(card).getByText(/could not be read/)).toBeVisible();
        expect(within(card).getAllByRole('term')).toHaveLength(1);
      });
    });

    it.each([
      ['en', 'Meal plan', 'Add to slots that already have meals', 'Other value'],
      ['pl', 'Plan posiłków', 'Dodaj do pór, które mają już posiłki', 'Inna wartość'],
    ])('labels every value in %s, also one it does not know', async (lng, plan, append, other) => {
      const card = await holdRows('execute_plan_import', {
        plan: { brandNewInner: 'inner value' },
        appendToOccupiedSlots: true,
        brandNewList: [{ brandNewColumn: 'cell value' }],
      });

      onTestFinished(async () => {
        await i18n.changeLanguage('en');
      });
      await act(() => i18n.changeLanguage(lng));

      expect(within(card).getByText(plan)).toBeInTheDocument();
      expect(within(card).getByText(append)).toBeInTheDocument();
      expect(card).toHaveTextContent(`${other}: inner value`);
      expect(within(card).getByRole('columnheader', { name: other })).toBeInTheDocument();
      expect(within(card).getByRole('cell', { name: 'cell value' })).toBeInTheDocument();
      expect(card).not.toHaveTextContent(/brandNew|appendTo/);
    });

    const week = {
      products: [{ name: 'Oats' }, { name: 'Milk' }],
      recipes: [{ name: 'Porridge', ingredients: [{ product: 'Oats', amount: 80 }] }],
      schedule: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-10-${String(11 - i).padStart(2, '0')}`,
        meals: [
          { type: 'Breakfast', recipe: 'Porridge' },
          { type: 'Dinner', recipe: 'Soup' },
        ],
      })),
    };

    it.each([
      [
        'en',
        ['Dates: 5 Oct 2026 – 11 Oct 2026', 'Meals: 14', 'Recipes: 1', 'Products: 2'],
        'Show all values',
      ],
      [
        'pl',
        ['Daty: 5 paź 2026 – 11 paź 2026', 'Posiłki: 14', 'Przepisy: 1', 'Produkty: 2'],
        'Pokaż wszystkie wartości',
      ],
    ])('sums up a week of meals in %s and folds the rest', async (lng, lines, show) => {
      const card = await holdRows('execute_plan_import', { plan: week });

      onTestFinished(async () => {
        await i18n.changeLanguage('en');
      });
      await act(() => i18n.changeLanguage(lng));

      for (const line of lines) expect(within(card).getByText(line)).toBeVisible();
      const inside = within(card).getAllByText('Soup');
      expect(inside).toHaveLength(7);
      expect(inside[0]).not.toBeVisible();

      // Native <details>: the browser opens it with Enter and Space as well.
      const summary = within(card).getByText(show);
      expect(summary.tagName).toBe('SUMMARY');
      await userEvent.click(summary);
      expect(inside[0]).toBeVisible();
    });

    it.each([
      [5, false],
      [6, true],
    ])('folds a list of %i rows: %s', async (length, folded) => {
      const card = await holdRows('execute_expense_import', {
        rows: Array.from({ length }, (_, i) => ({ amount: `${String(i)}.00` })),
      });

      expect(within(card).queryByText('Show all values') !== null).toBe(folded);
      const cell = within(card).getByText('4.00');
      if (folded) {
        expect(cell).not.toBeVisible();
        expect(within(card).getByText('6')).toBeVisible();
      } else {
        expect(cell).toBeVisible();
      }
    });

    it('names the wallet on every row of a check-in', async () => {
      const card = await holdRows(
        'record_check_in',
        {
          entries: [
            { walletId: 'w1', amount: '100.00' },
            { walletId: 'w2', amount: '250.00' },
          ],
        },
        { w1: 'Savings', w2: 'Bonds' },
      );

      expect(within(card).getByRole('columnheader', { name: 'Wallet' })).toBeInTheDocument();
      expect(cells(card)).toEqual([
        ['Savings', '100.00'],
        ['Bonds', '250.00'],
      ]);
    });

    it('names the product of every ingredient and says when a name is missing', async () => {
      const card = await holdRows(
        'create_recipe',
        {
          ingredients: [
            { productId: 'p1', amount: 80, unit: 'g' },
            { productId: 'constructor', amount: 200, unit: 'ml' },
          ],
        },
        { p1: 'Oats' },
      );

      expect(cells(card)).toEqual([
        ['Oats', '80', 'g'],
        ['name not found', '200', 'ml'],
      ]);
    });

    it('names the envelope, the payer and the participants of imported rows', async () => {
      const card = await holdRows(
        'execute_expense_import',
        {
          accountId: 'a1',
          rows: [
            {
              sourceKey: 's1',
              amount: '10.00',
              paidByPersonId: 'alex',
              participantIds: ['alex', 'bea'],
              accountId: 'a2',
            },
            { sourceKey: 's2', amount: '20.00', paidByPersonId: null },
          ],
        },
        { a1: 'Everyday', a2: 'Holidays', alex: 'Alex', bea: 'Bea' },
      );

      expect(within(card).getByText('Everyday')).toBeInTheDocument();
      expect(cells(card)).toEqual([
        ['10.00', 'Alex', 'Alex, Bea', 'Holidays'],
        ['20.00', '', '', ''],
      ]);
      expect(card).not.toHaveTextContent('s1');
    });

    it("shows the household's names of categories, and leaves a note that equals a code alone", async () => {
      const card = await holdRows(
        'execute_expense_import',
        {
          rows: [
            { amount: '10.00', category: 'Groceries', description: 'Groceries' },
            { amount: '20.00', category: 'c9', description: 'Spade' },
            { amount: '30.00', category: 'Health', description: 'Pills' },
          ],
        },
        { Groceries: 'Food', c9: 'Garden' },
      );

      expect(cells(card)).toEqual([
        ['10.00', 'Food', 'Groceries'],
        ['20.00', 'Garden', 'Spade'],
        ['30.00', 'Health', 'Pills'],
      ]);
    });

    it('shows the current name of a meal slot next to its new one', async () => {
      const card = await holdRows(
        'update_meal_schedule',
        {
          slots: [
            { id: 's1', name: 'Brunch' },
            { id: null, name: 'Supper' },
          ],
        },
        { s1: 'Breakfast' },
      );

      expect(
        within(card)
          .getAllByRole('columnheader')
          .map((h) => h.textContent),
      ).toEqual(['Current name', 'Name']);
      expect(cells(card)).toEqual([
        ['Breakfast', 'Brunch'],
        ['', 'Supper'],
      ]);
    });

    it('names the envelope and the people of a single expense', async () => {
      const card = await holdRows(
        'create_expense',
        { accountId: 'a1', participantIds: ['alex', 'bea'] },
        { a1: 'Everyday', alex: 'Alex', bea: 'Bea' },
      );

      expect(within(card).getByText('Everyday')).toBeInTheDocument();
      expect(within(card).getByText('Alex, Bea')).toBeInTheDocument();
    });

    it('says that names are missing on a card without any', async () => {
      const card = await holdRows('record_check_in', { entries: [{ walletId: 'w1' }] });

      expect(cells(card)).toEqual([['name not found']]);
    });

    it('warns on a destructive action', async () => {
      server.use(
        http.post(`${BASE}/messages`, () =>
          eventStream(sse('pending_action', { ...held, destructive: true }), sse('done', {})),
        ),
      );
      renderPanel();
      await openPanel();

      await ask('Archive it');

      expect(
        await screen.findByRole('region', {
          name: 'Confirm this change — it removes or overwrites data',
        }),
      ).toBeInTheDocument();
    });
  });

  describe('image attachments', () => {
    const photo = new File(['raw'], 'receipt.png', { type: 'image/png' });

    beforeAll(() => {
      Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    });

    beforeEach(() => {
      server.use(http.get(BASE, () => HttpResponse.json({ provider: 'Anthropic', images: true })));
      downscale.mockResolvedValue({
        ok: true,
        image: { mediaType: 'image/jpeg', data: 'c21hbGw=', previewUrl: 'blob:preview' },
      });
    });

    it('sends the downscaled image once and keeps only a note in the conversation', async () => {
      let body: unknown;
      server.use(
        http.post(`${BASE}/messages`, async ({ request }) => {
          body = await request.json();
          return eventStream(sse('text', { text: 'A grocery receipt.' }), sse('done', {}));
        }),
      );
      renderPanel();
      await openPanel();

      await userEvent.upload(screen.getByLabelText('Attach image'), photo);
      expect(await screen.findByRole('img', { name: 'Image to send' })).toBeInTheDocument();
      await ask('What is this?');

      expect(await screen.findByText('A grocery receipt.')).toBeInTheDocument();
      expect(body).toMatchObject({
        message: 'What is this?',
        image: { mediaType: 'image/jpeg', data: 'c21hbGw=' },
      });
      expect(screen.getByText('Image attached')).toBeInTheDocument();
      expect(screen.queryByRole('img', { name: 'Image to send' })).not.toBeInTheDocument();
      expect(window.localStorage.getItem('home-system-assistant:alex')).not.toContain('c21hbGw=');
    });

    it('explains a file it cannot use', async () => {
      downscale.mockResolvedValue({ ok: false, reason: 'type' });
      renderPanel();
      await openPanel();

      await userEvent.upload(screen.getByLabelText('Attach image'), photo);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Attach a JPEG, PNG or WebP image.',
      );
      expect(screen.queryByRole('img', { name: 'Image to send' })).not.toBeInTheDocument();
    });

    it('says so when the server refuses the image', async () => {
      server.use(
        http.post(`${BASE}/messages`, () =>
          HttpResponse.json({ errors: { image: ['too large'] } }, { status: 400 }),
        ),
      );
      renderPanel();
      await openPanel();

      await userEvent.upload(screen.getByLabelText('Attach image'), photo);
      await ask('Read this');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The assistant could not accept this image.',
      );
    });

    it('offers no attachment when the model takes text only', async () => {
      server.use(http.get(BASE, () => HttpResponse.json({ provider: 'Anthropic', images: false })));
      renderPanel();
      await openPanel();

      expect(screen.queryByRole('button', { name: 'Attach image' })).not.toBeInTheDocument();
    });
  });

  describe('statement attachments', () => {
    const statement = new File(['Data;Kwota\n2026-10-21;-29,38'], 'mbank.csv', {
      type: 'text/csv',
    });

    it('sends the statement once and keeps only its name in the conversation', async () => {
      let body: unknown;
      server.use(
        http.post(`${BASE}/messages`, async ({ request }) => {
          body = await request.json();
          return eventStream(sse('text', { text: 'One new row.' }), sse('done', {}));
        }),
      );
      renderPanel();
      await openPanel();

      await userEvent.upload(screen.getByLabelText('Attach statement'), statement);
      expect(await screen.findByText('mbank.csv')).toBeInTheDocument();
      await ask('Import this');

      expect(await screen.findByText('One new row.')).toBeInTheDocument();
      expect(body).toMatchObject({
        message: 'Import this',
        document: { name: 'mbank.csv', text: 'Data;Kwota\n2026-10-21;-29,38' },
      });
      expect(screen.getByText('Attached mbank.csv')).toBeInTheDocument();
      expect(window.localStorage.getItem('home-system-assistant:alex')).not.toContain('29,38');
    });

    it('says so when the server refuses the file', async () => {
      server.use(
        http.post(`${BASE}/messages`, () =>
          HttpResponse.json({ errors: { document: ['too long'] } }, { status: 400 }),
        ),
      );
      renderPanel();
      await openPanel();

      await userEvent.upload(screen.getByLabelText('Attach statement'), statement);
      await ask('Import this');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The assistant could not accept this file.',
      );
    });
  });

  it('stays open while the rest of the page is used', async () => {
    render(
      <>
        <button type="button">Elsewhere</button>
        <AssistantPanel subject="alex" />
      </>,
      { wrapper: createWrapper(new QueryClient()) },
    );
    await openPanel();

    await userEvent.click(screen.getByRole('button', { name: 'Elsewhere' }));

    expect(screen.getByRole('dialog', { name: 'Assistant' })).toBeInTheDocument();
  });

  it('renders nothing while the assistant is switched off', async () => {
    server.use(http.get(BASE, () => new HttpResponse(null, { status: 404 })));
    const client = new QueryClient();
    renderPanel('alex', client);

    act(() => {
      window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT));
    });

    await vi.waitFor(() => {
      expect(client.getQueryState(['assistant', 'status'])?.status).toBe('success');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
