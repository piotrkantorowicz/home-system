import { LeaveGuard } from '@shared/components/layout/LeaveGuard';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { delay, http, HttpResponse } from 'msw';
import {
  createMemoryRouter,
  MemoryRouter,
  Outlet,
  parsePath,
  Route,
  RouterProvider,
  Routes,
} from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';
import { BUILT_IN_CATEGORIES } from '../lib/categories';
import { currentMonth, monthEnd, shiftMonth, todayLocal } from '../lib/dates';

import ExpenseDetailPage from './ExpenseDetailPage';
import ExpensesPage from './ExpensesPage';

import type { FakeHouseholdState } from '@/test/utils/householdState';
import type * as DownscaleModule from '@shared/assistant/downscaleImage';
import type { BoundFunctions, queries } from '@testing-library/react';

import { server } from '@/test/mocks/server';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

const household: FakeHouseholdState = {
  household: { id: 'h1' },
  myRole: 'Owner',
  myPersonId: 'me',
  members: [
    { personId: 'me', displayName: 'Alex', role: 'Owner', isManaged: false },
    { personId: 'bea', displayName: 'Bea', role: 'Adult', isManaged: false },
    { personId: 'kid', displayName: 'Sam', role: 'Child', isManaged: true },
  ],
};
// jsdom has no canvas; the shrinking is browser work.
const downscale = vi.hoisted(() => vi.fn());
vi.mock('@shared/assistant/downscaleImage', async (importOriginal) => ({
  ...(await importOriginal<typeof DownscaleModule>()),
  downscaleImage: downscale,
}));
vi.mock('@modules/household', async () => {
  const { useFakeHousehold } = await import('@/test/utils/householdState');
  return { useHousehold: useFakeHousehold };
});
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'alex' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050';
// "Save" or "Save 12.50"; not "Save without checking".
const SAVE = /^Save( [\d.\s]+)?$/;
const account = (id: string, name: string, visibility: string, owner: string | null = null) => ({
  id,
  name,
  visibility,
  ownerPersonId: owner,
  isArchived: false,
  revision: 1,
  createdAt: '2026-10-02T10:00:00Z',
});
const shared = account('a1', 'Everyday', 'Household');
const mine = account('a2', 'Mine', 'Personal', 'me');

const expense = {
  id: 'e1',
  accountId: 'a1',
  amount: '100.00',
  category: 'Groceries',
  lines: [{ category: 'Groceries', amount: '100.00' }],
  merchant: null,
  occurredOn: '2026-10-01',
  fundingSource: 'Individual',
  paidByPersonId: 'bea',
  paidByDisplayName: 'Bea',
  addedByPersonId: 'me',
  addedByDisplayName: 'Alex',
  revision: 1,
  createdAt: '2026-10-01T10:00:00Z',
  isVoided: false,
  shares: [
    { personId: 'me', personDisplayName: 'Alex', amount: '50.00' },
    { personId: 'bea', personDisplayName: 'Bea', amount: '50.00' },
  ],
  history: [
    {
      revisionNumber: 1,
      operation: 'Create',
      actorPersonId: 'me',
      actorDisplayName: 'Alex',
      reason: null,
      createdAt: '2026-10-01T10:00:00Z',
      snapshot: {
        amount: '100.00',
        category: 'Groceries',
        lines: [{ category: 'Groceries', amount: '100.00' }],
        merchant: null,
        occurredOn: '2026-10-01',
        fundingSource: 'Individual',
        paidByPersonId: 'bea',
        paidByDisplayName: 'Bea',
        addedByPersonId: 'me',
        addedByDisplayName: 'Alex',
        isVoided: false,
        shares: [
          { personId: 'me', personDisplayName: 'Alex', amount: '50.00' },
          { personId: 'bea', personDisplayName: 'Bea', amount: '50.00' },
        ],
      },
    },
  ],
};

let client: QueryClient;
let listItems: Record<string, unknown>[];
let listStatus: number;
let listParams: URLSearchParams[];

function ui(path: string, state?: unknown) {
  return (
    <HouseholdStateContext value={{ ...household }}>
      <ToastProvider>
        <MemoryRouter initialEntries={[{ ...parsePath(path), state }]}>
          <Routes>
            <Route path="/budget" element={<BudgetLayout />}>
              <Route path="expenses" element={<ExpensesPage />} />
              <Route path="expenses/:id" element={<ExpenseDetailPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </HouseholdStateContext>
  );
}

function renderAt(path: string, state?: unknown) {
  const Wrapper = createWrapper(client);
  return render(<Wrapper>{ui(path, state)}</Wrapper>);
}

const page = (items: Record<string, unknown>[]) => ({
  items,
  totalCount: items.length,
  page: 1,
  pageSize: 25,
  activeCount: items.length,
  totalAmount: '150.00',
  yourShareAmount: '50.00',
  dailyTotals: [{ date: '2026-10-02', total: '120.00', count: 3 }],
});

beforeEach(() => {
  initI18n([budgetModule]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  household.myRole = 'Owner';
  window.localStorage.clear();
  listItems = [];
  listStatus = 200;
  listParams = [];
  server.use(
    http.get(`${BASE}/api/budget`, () => HttpResponse.json({ id: 'b1', currency: 'PLN' })),
    http.get(`${BASE}/api/budget/accounts`, () =>
      HttpResponse.json({ items: [shared, mine], totalCount: 2, page: 1, pageSize: 100 }),
    ),
    http.get(`${BASE}/api/budget/expenses`, ({ request }) => {
      listParams.push(new URL(request.url).searchParams);
      return listStatus === 200
        ? HttpResponse.json(page(listItems))
        : new HttpResponse(null, { status: listStatus });
    }),
    http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(expense)),
  );
});

async function openAddForm() {
  renderAt('/budget/expenses');
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  return screen.findByRole('dialog');
}

describe('Totals', () => {
  it('leaves out your share under a category filter, where the server sends none', async () => {
    server.use(
      http.get(`${BASE}/api/budget/expenses`, () =>
        HttpResponse.json({ ...page([expense]), yourShareAmount: null }),
      ),
    );
    renderAt('/budget/expenses?category=Health');

    expect(await screen.findByText(/150\.00/)).toBeVisible();
    expect(screen.queryByText(/your share of split costs/)).not.toBeInTheDocument();
  });
});

describe('Add expense', () => {
  it('starts in a personal envelope while Just mine is shown', async () => {
    renderAt('/budget/expenses?scope=personal');
    await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));

    expect(within(screen.getByRole('dialog')).getByLabelText('Envelope')).toHaveValue('a2');
  });

  it.each([
    {
      language: 'en',
      field: 'Envelope',
      labels: ['Everyday · shared', 'Mine · only you', 'Toys · Sam, visible to adults'],
    },
    {
      language: 'pl',
      field: 'Koperta',
      labels: ['Everyday · wspólna', 'Mine · tylko Ty', 'Toys · Sam, widzą dorośli'],
    },
  ])(
    'says who sees each envelope, own and managed apart ($language)',
    async ({ language, field, labels }) => {
      server.use(
        http.get(`${BASE}/api/budget/accounts`, () =>
          HttpResponse.json({
            items: [shared, mine, account('a3', 'Toys', 'Personal', 'kid')],
            totalCount: 3,
            page: 1,
            pageSize: 100,
          }),
        ),
      );
      await i18n.changeLanguage(language);
      try {
        renderAt('/budget/expenses?add=1');
        const select = await within(await screen.findByRole('dialog')).findByRole('combobox', {
          name: field,
        });

        expect(
          within(select)
            .getAllByRole('option')
            .map((o) => o.textContent),
        ).toEqual(labels);
      } finally {
        await i18n.changeLanguage('en');
      }
    },
  );

  describe('several in a row', () => {
    const holidays = account('a4', 'Holidays', 'Household');
    let created: { clientRequestId: string }[];

    beforeEach(() => {
      created = [];
      server.use(
        http.get(`${BASE}/api/budget/accounts`, () =>
          HttpResponse.json({
            items: [shared, mine, holidays],
            totalCount: 3,
            page: 1,
            pageSize: 100,
          }),
        ),
        http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
          created.push((await request.json()) as { clientRequestId: string });
          return HttpResponse.json(
            { expenseId: 'new', revision: 1, created: true },
            { status: 201 },
          );
        }),
      );
    });

    it('stays open after Save and add another, with the date and envelope kept', async () => {
      const dialog = await openAddForm();
      const amount = within(dialog).getByLabelText('Amount (PLN)');
      await userEvent.selectOptions(within(dialog).getByLabelText('Envelope'), 'a4');
      await userEvent.clear(within(dialog).getByLabelText('Purchase date'));
      await userEvent.type(within(dialog).getByLabelText('Purchase date'), '2026-10-05');
      await userEvent.type(within(dialog).getByLabelText('What for'), 'Tickets');
      await userEvent.type(amount, '10');
      const another = within(dialog).getByRole('button', { name: 'Save and add another' });
      await waitFor(() => {
        expect(another).toBeEnabled();
      });
      await userEvent.click(another);

      await waitFor(() => {
        expect(amount).toHaveValue('');
      });
      expect(amount).toHaveFocus();
      expect(within(dialog).getByLabelText('What for')).toHaveValue('');
      await userEvent.type(amount, '20');
      const save = within(dialog).getByRole('button', { name: SAVE });
      await waitFor(() => {
        expect(save).toBeEnabled();
      });
      await userEvent.click(save);

      await waitFor(() => {
        expect(dialog).not.toBeInTheDocument();
      });
      expect(created).toMatchObject([
        { accountId: 'a4', occurredOn: '2026-10-05', amount: '10', description: 'Tickets' },
        { accountId: 'a4', occurredOn: '2026-10-05', amount: '20', description: null },
      ]);
      expect(created[0]?.clientRequestId).not.toBe(created[1]?.clientRequestId);
    });

    const addAnother = async (dialog: HTMLElement, amount: string) => {
      await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), amount);
      const another = within(dialog).getByRole('button', { name: 'Save and add another' });
      await waitFor(() => {
        expect(another).toBeEnabled();
      });
      await userEvent.click(another);
    };

    it('confirms inside the form, where a tap does not close it', async () => {
      const dialog = await openAddForm();
      await addAnother(dialog, '10');

      const text = 'Added 10.00 PLN. Enter the next expense.';
      await userEvent.click(await within(dialog).findByText(text));
      expect(dialog).toBeInTheDocument();
      expect(screen.queryByText('Expense added.')).not.toBeInTheDocument();
    });

    it.each(['25', '10'])(
      'takes %s as the next amount when typed while the save runs',
      async (next) => {
        server.use(
          http.post(`${BASE}/api/budget/expenses`, async () => {
            await delay(300);
            return HttpResponse.json(
              { expenseId: 'new', revision: 1, created: true },
              { status: 201 },
            );
          }),
        );
        const dialog = await openAddForm();
        await addAnother(dialog, '10');
        // The sent amount is selected, so typing replaces it.
        await userEvent.keyboard(next);
        expect(within(dialog).queryByText(/^Added/)).not.toBeInTheDocument();

        await within(dialog).findByText(/^Added 10\.00 PLN/);
        expect(within(dialog).getByLabelText('Amount (PLN)')).toHaveValue(next);
      },
    );

    it('keeps what was typed for the next expense while the save ran', async () => {
      const request: { finish?: () => void } = {};
      const saving = new Promise<void>((resolve) => {
        request.finish = resolve;
      });
      server.use(
        http.post(`${BASE}/api/budget/expenses`, async () => {
          await saving;
          return HttpResponse.json(
            { expenseId: 'new', revision: 1, created: true },
            { status: 201 },
          );
        }),
      );
      const dialog = await openAddForm();
      await userEvent.type(within(dialog).getByLabelText('What for'), 'Tickets');
      await addAnother(dialog, '10');
      const amount = within(dialog).getByLabelText('Amount (PLN)');
      await userEvent.clear(amount);
      await userEvent.type(amount, '25');
      await userEvent.selectOptions(within(dialog).getByLabelText('Envelope'), 'a4');
      request.finish?.();

      await within(dialog).findByText(/^Added 10\.00 PLN/);
      expect(amount).toHaveValue('25');
      expect(within(dialog).getByLabelText('Envelope')).toHaveValue('a4');
      expect(within(dialog).getByLabelText('What for')).toHaveValue('');
    });

    it('keeps the payer and the split for the next expense', async () => {
      const dialog = await openAddForm();
      await userEvent.click(within(dialog).getByRole('radio', { name: /Bea/ }));
      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Alex' }));
      await addAnother(dialog, '10');
      await within(dialog).findByText(/^Added 10\.00 PLN/);
      await addAnother(dialog, '20');
      await within(dialog).findByText(/^Added 20\.00 PLN/);

      const people = { paidByPersonId: 'bea', participantIds: ['bea'] };
      expect(created).toMatchObject([people, people]);
    });

    it('keeps everything when the save fails', async () => {
      server.use(
        http.post(`${BASE}/api/budget/expenses`, () => new HttpResponse(null, { status: 500 })),
      );
      const dialog = await openAddForm();
      await userEvent.type(within(dialog).getByLabelText('What for'), 'Tickets');
      await addAnother(dialog, '10');

      expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Amount (PLN)')).toHaveValue('10');
      expect(within(dialog).getByLabelText('What for')).toHaveValue('Tickets');
      expect(within(dialog).queryByText(/^Added/)).not.toBeInTheDocument();
    });

    it("ignores another person's last envelope", async () => {
      window.localStorage.setItem('home-system-budget-envelope:bea', 'a4');
      const dialog = await openAddForm();

      expect(within(dialog).getByLabelText('Envelope')).toHaveValue('a1');
    });

    it('starts the next expense in the envelope used last', async () => {
      const dialog = await openAddForm();
      await userEvent.selectOptions(within(dialog).getByLabelText('Envelope'), 'a4');
      await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '10');
      const save = within(dialog).getByRole('button', { name: SAVE });
      await waitFor(() => {
        expect(save).toBeEnabled();
      });
      await userEvent.click(save);
      await waitFor(() => {
        expect(dialog).not.toBeInTheDocument();
      });

      await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
      const next = await screen.findByRole('dialog');
      expect(within(next).getByLabelText('Envelope')).toHaveValue('a4');
    });

    it('ignores the envelope used last when it is not in the scope on screen', async () => {
      window.localStorage.setItem('home-system-budget-envelope:me', 'a2');
      const dialog = await openAddForm();

      expect(within(dialog).getByLabelText('Envelope')).toHaveValue('a1');
    });
  });

  it('explains that an envelope is needed when there is none to choose', async () => {
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () =>
        HttpResponse.json({
          items: [{ ...shared, isArchived: true }],
          totalCount: 1,
          page: 1,
          pageSize: 100,
        }),
      ),
    );
    const dialog = await openAddForm();

    expect(await within(dialog).findByText('No envelope to use')).toBeVisible();
    expect(within(dialog).getByRole('link', { name: 'Go to envelopes' })).toHaveAttribute(
      'href',
      '/budget/envelopes',
    );
    expect(within(dialog).queryByLabelText('Envelope')).not.toBeInTheDocument();
  });

  it('opens the form from ?add=1 (the phone tab bar action) and drops the flag on close', async () => {
    renderAt('/budget/expenses?add=1');
    const dialog = await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(dialog).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('records a shared expense with the caller as recorder and an explicit payer and split', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
    const dialog = await openAddForm();
    expect(within(dialog).getByText('Recorded by Alex (you)')).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '12,50');
    await userEvent.type(within(dialog).getByLabelText('What for'), 'Bus tickets');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Transport' }));
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Bea' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Alex' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      accountId: 'a1',
      amount: '12.50',
      occurredOn: todayLocal(),
      category: 'Transport',
      lines: null,
      merchant: null,
      fundingSource: 'Individual',
      paidByPersonId: 'bea',
      participantIds: ['bea'],
      description: 'Bus tickets',
    });
    expect((create.mock.calls[0]?.[0] as { clientRequestId: string }).clientRequestId).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });

  it('previews each share live in integer cents, remainder to the lowest person id, whatever the tick order', async () => {
    const original = household.members;
    // Ids sort as cy < me < zed; ticking order below is deliberately different.
    household.members = [
      { personId: 'zed', displayName: 'Zed', role: 'Adult', isManaged: false },
      { personId: 'me', displayName: 'Alex', role: 'Owner', isManaged: false },
      { personId: 'cy', displayName: 'Cy', role: 'Adult', isManaged: false },
    ];
    try {
      const dialog = await openAddForm();
      await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '100,00');

      const share = (name: string) =>
        within(
          within(dialog).getByRole('checkbox', { name }).closest('label') as HTMLElement,
        ).getByText(/^\d+\.\d{2}$/).textContent;
      expect(share('Cy')).toBe('33.34');
      expect(share('Alex')).toBe('33.33');
      expect(share('Zed')).toBe('33.33');
      expect(within(dialog).getByRole('button', { name: 'Save 100.00' })).toBeVisible();

      await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Cy' }));
      expect(share('Alex')).toBe('50.00');
      expect(share('Zed')).toBe('50.00');
    } finally {
      household.members = original;
    }
  });

  it('sends household funds with nobody credited and no split', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
    const dialog = await openAddForm();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '20');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Household account' }));
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      fundingSource: 'HouseholdFunds',
      paidByPersonId: null,
      participantIds: [],
      description: null,
    });
  });

  it('keeps Save outside the scrolling body so it stays reachable on a phone', async () => {
    const dialog = await openAddForm();
    const save = within(dialog).getByRole('button', { name: SAVE });

    expect(save.closest('.overflow-y-auto')).toBeNull();
    expect(within(dialog).getByLabelText('Amount (PLN)')).toHaveFocus();
    expect(within(dialog).getByLabelText('Amount (PLN)')).toHaveAttribute('inputmode', 'decimal');
  });

  it('validates amount and participants before sending', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, () => {
        create();
        return HttpResponse.json({});
      }),
    );
    const dialog = await openAddForm();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '12.3456');
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await within(dialog).findByText('Enter a positive amount with at most two decimals.');
    expect(within(dialog).getByLabelText('Amount (PLN)')).toHaveAccessibleDescription(
      'Enter a positive amount with at most two decimals.',
    );
    expect(create).not.toHaveBeenCalled();

    await userEvent.clear(within(dialog).getByLabelText('Amount (PLN)'));
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '5');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Alex' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Bea' }));
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Choose at least one person.',
    );
    expect(
      within(dialog).getByRole('group', { name: 'Split equally between' }),
    ).toHaveAccessibleDescription('Choose at least one person.');
  });

  it('takes a pasted amount with a thousands separator and splits it', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
    const dialog = await openAddForm();
    await userEvent.click(within(dialog).getByLabelText('Amount (PLN)'));
    await userEvent.paste('1\u202f234,50');

    expect(within(dialog).getAllByText('617.25')).toHaveLength(2);
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /^Save 1\s234\.50$/ })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: /^Save 1\s234\.50$/ }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });
    expect(create.mock.calls[0]?.[0]).toMatchObject({ amount: '1234.50' });
  });

  it.each([
    ['1.234', /Not clear which amount this is/],
    ['10 000 000 000', /The amount is too large/],
    ['100 EUR', /This amount is in another currency. Enter it in PLN/],
  ])('shows no shares for %s and says why on save', async (text, message) => {
    const dialog = await openAddForm();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), text);

    expect(within(dialog).getAllByText('–')).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText(message)).toBeVisible();
  });

  it('hides funding, payer and split for a personal envelope and names the owner as payer', async () => {
    const dialog = await openAddForm();
    await userEvent.selectOptions(within(dialog).getByLabelText('Envelope'), 'a2');
    expect(within(dialog).queryByLabelText('Funded by')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Paid by')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Paid by You, the owner of this envelope.')).toBeVisible();
  });

  it('explains household funds: nobody credited, nothing split', async () => {
    const dialog = await openAddForm();
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Household account' }));
    expect(within(dialog).getByText(/nobody is credited and nothing is split/)).toBeVisible();
    expect(within(dialog).queryByRole('checkbox', { name: 'Alex' })).not.toBeInTheDocument();
  });

  it('flags a future date without blocking it', async () => {
    const dialog = await openAddForm();
    await userEvent.clear(within(dialog).getByLabelText('Purchase date'));
    await userEvent.type(within(dialog).getByLabelText('Purchase date'), '2999-01-01');
    expect(await within(dialog).findByText('This date is in the future.')).toBeVisible();
  });
});

describe('Add expense before envelopes arrive', () => {
  it('waits for the envelope list so an envelope is always chosen', async () => {
    server.use(
      http.get(`${BASE}/api/budget/accounts`, async () => {
        await delay(150);
        return HttpResponse.json({ items: [shared, mine], totalCount: 2, page: 1, pageSize: 100 });
      }),
    );
    client.clear();
    renderAt('/budget/expenses');
    await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
    // The form arrives after the dialog opened.
    const envelope = await waitFor(() =>
      within(screen.getByRole('dialog')).getByLabelText('Envelope'),
    );
    expect(envelope).toHaveValue('a1');
  });

  it('keeps one dialog while the form loads, so focus goes back to Add expense', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(`${BASE}/api/budget/accounts`, async () => {
        await held;
        return HttpResponse.json({ items: [shared, mine], totalCount: 2, page: 1, pageSize: 100 });
      }),
    );
    client.clear();
    renderAt('/budget/expenses');
    const opener = await screen.findByRole('button', { name: 'Add expense' });
    await userEvent.click(opener);
    expect(within(screen.getByRole('dialog')).getByRole('status')).toBeInTheDocument();

    release();
    const amount = await screen.findByLabelText('Amount (PLN)');
    expect(amount).toHaveFocus();
    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });
});

describe('Duplicate hint', () => {
  async function fillAmount(dialog: HTMLElement) {
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '100');
  }

  it('looks up the authorised list with an exact amount, category and ±2 day window', async () => {
    const dialog = await openAddForm();
    await userEvent.clear(within(dialog).getByLabelText('Purchase date'));
    await userEvent.type(within(dialog).getByLabelText('Purchase date'), '2026-10-01');
    await fillAmount(dialog);
    await waitFor(() => {
      expect(listParams.some((p) => p.get('amount') === '100')).toBe(true);
    });
    const hint = listParams.find((p) => p.get('amount') === '100');
    expect(hint?.get('category')).toBe('Groceries');
    expect(hint?.get('from')).toBe('2026-09-29');
    expect(hint?.get('to')).toBe('2026-10-03');
    expect(hint?.get('pageSize')).toBe('5');
    expect(hint?.get('excludeId')).toBeNull();
  });

  it('warns about matches, blocks saving until "Keep both", and can cancel before creating', async () => {
    listItems = [expense];
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
    const dialog = await openAddForm();
    await fillAmount(dialog);
    await within(dialog).findByText('1 similar expense already exists');
    expect(within(dialog).getByText(/^1 Oct 2026 · Groceries/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: SAVE })).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep both' }));
    expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(create).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps a similar expense amount on the line of its currency', async () => {
    listItems = [expense];
    const dialog = await openAddForm();
    await fillAmount(dialog);
    await within(dialog).findByText('1 similar expense already exists');

    // Read raw: the text matchers would turn the no-break space into a plain one.
    const row = within(dialog).getByText(/^1 Oct 2026 · Groceries/);
    expect(row.textContent).toMatch(/\.\d\d\u00a0PLN ·/);
  });

  it('asks before cancelling the warning discards a correction', async () => {
    listItems = [{ ...expense, id: 'e2' }];
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog');
    const reason = within(dialog).getByLabelText('Reason');
    await userEvent.type(reason, 'typo');
    await within(dialog).findByText('1 similar expense already exists');
    const warning = within(dialog)
      .getAllByRole('status')
      .find((region) => within(region).queryByRole('button', { name: 'Cancel' }));
    if (!warning) throw new Error('The warning offers no Cancel');
    await userEvent.click(within(warning).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(reason).toHaveValue('typo');
  });

  it('cancelling the warning closes the form without creating anything', async () => {
    listItems = [expense];
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, () => {
        create();
        return HttpResponse.json({});
      }),
    );
    const dialog = await openAddForm();
    await fillAmount(dialog);
    await within(dialog).findByText('1 similar expense already exists');
    const warning = within(dialog)
      .getAllByRole('status')
      .find((region) => within(region).queryByRole('button', { name: 'Cancel' }));
    if (!warning) throw new Error('The warning offers no Cancel');
    await userEvent.click(within(warning).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('makes a changed amount re-check and drops the earlier decision', async () => {
    listItems = [expense];
    const dialog = await openAddForm();
    await fillAmount(dialog);
    await within(dialog).findByText('1 similar expense already exists');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep both' }));
    expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();

    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '5');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeDisabled();
    });
  });

  it('never calls a failed lookup "no matches": offers retry and an explicit save without checking', async () => {
    listStatus = 500;
    const dialog = await openAddForm();
    await fillAmount(dialog);
    await within(dialog).findByText('Could not check for similar expenses.');
    expect(within(dialog).queryByText(/similar expense/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: SAVE })).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save without checking' }));
    expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
  });
});

describe('Split across categories', () => {
  const splitExpense = {
    ...expense,
    merchant: 'Lidl',
    lines: [
      { category: 'Groceries', amount: '70.00' },
      { category: 'Health', amount: '30.00' },
    ],
  };
  const sent = vi.fn();

  beforeEach(() => {
    sent.mockClear();
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        sent(await request.json());
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        sent(await request.json());
        return HttpResponse.json({ expenseId: 'e1', revision: 2, created: false });
      }),
    );
  });

  async function openCorrection(stored: Record<string, unknown>) {
    server.use(http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(stored)));
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Reason'), 'typo');
    return dialog;
  }

  const save = async (dialog: BoundFunctions<typeof queries>) => {
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(dialog.getByRole('button', { name: SAVE }));
  };

  it('sends the lines and the merchant once everything is assigned', async () => {
    const dialog = within(await openAddForm());
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    expect(dialog.getByText('Enter the amount to see what is left.')).toBeVisible();
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '100');
    await userEvent.type(dialog.getByRole('textbox', { name: /Shop or seller/ }), ' Lidl ');
    await userEvent.selectOptions(dialog.getByLabelText('Category 2'), 'Health');
    await userEvent.type(dialog.getByLabelText('Groceries, amount in PLN'), '70,00');
    expect(dialog.getByText('30.00 PLN left to assign.')).toBeVisible();

    await save(dialog);
    expect(await dialog.findByRole('alert')).toHaveTextContent(/./);
    expect(sent).not.toHaveBeenCalled();

    await userEvent.type(dialog.getByLabelText('Health, amount in PLN'), '35');
    expect(
      dialog.getByText('5.00 PLN too much is assigned.', { selector: '[role=status]' }),
    ).toBeVisible();
    await save(dialog);
    expect(await dialog.findByRole('alert')).toHaveTextContent('5.00 PLN too much is assigned.');
    expect(sent).not.toHaveBeenCalled();
    await userEvent.clear(dialog.getByLabelText('Health, amount in PLN'));
    await userEvent.type(dialog.getByLabelText('Health, amount in PLN'), '30');
    expect(dialog.getByText('Everything is assigned.')).toBeVisible();
    await save(dialog);

    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1);
    });
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      amount: '100',
      category: null,
      lines: [
        { category: 'Groceries', amount: '70.00' },
        { category: 'Health', amount: '30' },
      ],
      merchant: 'Lidl',
    });
    expect(listParams.some((p) => p.getAll('category').join() === 'Groceries,Health')).toBe(true);
  });

  it('offers each category once and goes back to one when the others are removed', async () => {
    const dialog = within(await openAddForm());
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    await userEvent.selectOptions(dialog.getByLabelText('Category 2'), 'Health');
    expect(
      within(dialog.getByLabelText('Category 1')).queryByRole('option', { name: 'Health' }),
    ).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Add a category' }));
    expect(dialog.getByLabelText('Category 3')).toBeVisible();

    await userEvent.click(
      dialog.getAllByRole('button', { name: /^Remove / }).at(-1) ?? document.body,
    );
    await userEvent.click(dialog.getByRole('button', { name: 'Remove Groceries' }));
    expect(dialog.getByRole('radio', { name: 'Health' })).toBeChecked();
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '20');
    await save(dialog);

    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1);
    });
    expect(sent.mock.calls[0]?.[0]).toMatchObject({ category: 'Health', lines: null });
  });

  it('keeps the lines and the merchant in a correction of something else', async () => {
    const dialog = await openCorrection(splitExpense);
    await userEvent.type(dialog.getByRole('textbox', { name: /What for/ }), 'Shopping');
    await save(dialog);

    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1);
    });
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      category: null,
      lines: splitExpense.lines,
      merchant: 'Lidl',
      description: 'Shopping',
    });
  });

  it('ends a split with one line and clears the merchant with an empty one', async () => {
    const dialog = await openCorrection(splitExpense);
    await userEvent.click(dialog.getByRole('button', { name: 'Remove Health' }));
    await userEvent.clear(dialog.getByRole('textbox', { name: /Shop or seller/ }));
    await save(dialog);

    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1);
    });
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      category: null,
      lines: [{ category: 'Groceries', amount: '100.00' }],
      merchant: '',
    });
  });

  it('takes over the lines that somebody else saved, unless the categories were changed here', async () => {
    let stored: Record<string, unknown> = expense;
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(stored)),
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        const body = (await request.json()) as { expectedRevision: number };
        sent(body);
        return body.expectedRevision === 2
          ? HttpResponse.json({ expenseId: 'e1', revision: 3, created: false })
          : new HttpResponse(null, { status: 409 });
      }),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Reason'), 'typo');
    await userEvent.type(dialog.getByRole('textbox', { name: /What for/ }), 'Mine');
    stored = { ...splitExpense, revision: 2 };
    await save(dialog);
    await dialog.findByText(/Someone else changed this expense/);
    expect(dialog.getByLabelText('Health, amount in PLN')).toHaveValue('30.00');

    await save(dialog);
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(2);
    });
    expect(sent.mock.calls[1]?.[0]).toMatchObject({
      category: null,
      lines: splitExpense.lines,
      merchant: 'Lidl',
      description: 'Mine',
    });
  });

  it('keeps a category that was archived since in a correction', async () => {
    server.use(
      http.get(`${BASE}/api/budget/categories`, () =>
        HttpResponse.json(
          BUILT_IN_CATEGORIES.map((c) => (c.code === 'Health' ? { ...c, isArchived: true } : c)),
        ),
      ),
    );
    const dialog = await openCorrection(splitExpense);
    await userEvent.click(dialog.getByRole('button', { name: 'Remove Groceries' }));
    expect(dialog.getByRole('radio', { name: /^Health/ })).toBeChecked();
    await save(dialog);
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1);
    });
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      lines: [{ category: 'Health', amount: '100.00' }],
    });
  });

  /** Opens the correction of `before`; the first save is refused, because `after` is stored by then. */
  async function conflict(
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    edit: (dialog: BoundFunctions<typeof queries>) => Promise<void>,
  ) {
    let stored = before;
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(stored)),
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        const body = (await request.json()) as { expectedRevision: number };
        sent(body);
        return body.expectedRevision === 2
          ? HttpResponse.json({ expenseId: 'e1', revision: 3, created: false })
          : new HttpResponse(null, { status: 409 });
      }),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Reason'), 'typo');
    await edit(dialog);
    stored = { ...after, revision: 2 };
    await save(dialog);
    await dialog.findByText(/Someone else changed this expense/);
    return dialog;
  }

  it('keeps the lines changed here after a conflict', async () => {
    const dialog = await conflict(
      splitExpense,
      { ...splitExpense, description: 'Theirs' },
      async (form) => {
        for (const [name, amount] of [
          ['Groceries', '60'],
          ['Health', '40'],
        ]) {
          const field = form.getByLabelText(`${name ?? ''}, amount in PLN`);
          await userEvent.clear(field);
          await userEvent.type(field, amount ?? '');
        }
      },
    );
    expect(dialog.getByLabelText('Health, amount in PLN')).toHaveValue('40');
    expect(dialog.queryByText(/They also split it/)).not.toBeInTheDocument();
    await save(dialog);
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(2);
    });
    expect(sent.mock.calls[1]?.[0]).toMatchObject({
      lines: [
        { category: 'Groceries', amount: '60' },
        { category: 'Health', amount: '40' },
      ],
      description: 'Theirs',
    });
  });

  it("shows somebody else's split instead of the one category chosen here, and says so", async () => {
    const dialog = await conflict(expense, splitExpense, async (form) => {
      await userEvent.click(form.getByText('Transport', { exact: true }));
    });
    expect(dialog.getByText(/They also split it/)).toBeVisible();
    expect(dialog.getByLabelText('Health, amount in PLN')).toHaveValue('30.00');
    await save(dialog);
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(2);
    });
    expect(sent.mock.calls[1]?.[0]).toMatchObject({ category: null, lines: splitExpense.lines });
  });

  it('keeps a split ended here when somebody else changed something else', async () => {
    const dialog = await conflict(
      splitExpense,
      { ...splitExpense, description: 'Theirs' },
      async (form) => {
        await userEvent.click(form.getByRole('button', { name: 'Remove Health' }));
      },
    );
    expect(dialog.getByRole('radio', { name: 'Groceries' })).toBeChecked();
    expect(dialog.queryByText(/They also split it/)).not.toBeInTheDocument();
  });

  it('takes the sum error away when another line or the total is corrected', async () => {
    const dialog = within(await openAddForm());
    const total = dialog.getByLabelText('Amount (PLN)');
    await userEvent.type(total, '100');
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    const [first, second] = dialog.getAllByLabelText(/, amount in PLN$/) as [
      HTMLElement,
      HTMLElement,
    ];
    await userEvent.type(first, '60');
    await userEvent.type(second, '30');
    await save(dialog);
    expect(await dialog.findByRole('alert')).toHaveTextContent('10.00 PLN left to assign.');

    await userEvent.clear(first);
    await userEvent.type(first, '70');
    await waitFor(() => {
      expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(second).toBeValid();

    await userEvent.clear(total);
    await userEvent.type(total, '110');
    expect(await dialog.findByRole('alert')).toHaveTextContent('10.00 PLN left to assign.');
    await userEvent.clear(total);
    await userEvent.type(total, '100');
    await waitFor(() => {
      expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('moves the focus on when the pressed button goes away', async () => {
    const dialog = within(await openAddForm());
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    expect(dialog.getByLabelText('Groceries, amount in PLN')).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: 'Add a category' }));
    const amounts = () => dialog.getAllByLabelText(/, amount in PLN$/);
    await userEvent.type(amounts()[2] ?? document.body, '3');
    await userEvent.click(dialog.getAllByRole('button', { name: /^Remove / })[1] ?? document.body);
    expect(amounts()).toHaveLength(2);
    expect(amounts()[1]).toHaveFocus();
    expect(amounts()[1]).toHaveValue('3');
    await userEvent.click(dialog.getAllByRole('button', { name: /^Remove / })[1] ?? document.body);
    expect(dialog.getByRole('radio', { name: 'Groceries' })).toHaveFocus();
  });

  it('lists the categories of every line in the same order', async () => {
    const dialog = within(await openAddForm());
    const names = () =>
      within(dialog.getByLabelText('Category 1'))
        .getAllByRole('option')
        .map((option) => option.textContent);
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    const before = names();
    await userEvent.selectOptions(dialog.getByLabelText('Category 1'), before.at(-1) ?? '');
    await userEvent.selectOptions(dialog.getByLabelText('Category 1'), before[1] ?? '');
    expect(names()).toEqual(before);
  });

  it('keeps a line added while the expense before it is being saved', async () => {
    let answer: () => void = () => undefined;
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
    const dialog = within(await openAddForm());
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '10');
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    for (const field of dialog.getAllByLabelText(/, amount in PLN$/))
      await userEvent.type(field, '5');
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: 'Save and add another' })).toBeEnabled();
    });
    await userEvent.click(dialog.getByRole('button', { name: 'Save and add another' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Add a category' }));
    answer();
    await dialog.findByText(/^Added 10\.00 PLN/);
    expect(dialog.getByLabelText('Category 3')).toBeVisible();
  });

  it('shows in the history how a correction split the expense', async () => {
    const [first] = expense.history;
    const { lines, merchant } = splitExpense;
    const split = {
      ...first,
      revisionNumber: 2,
      operation: 'Update',
      snapshot: { ...first?.snapshot, lines, merchant },
    };
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () =>
        HttpResponse.json({ ...splitExpense, revision: 2, history: [first, split] }),
      ),
    );
    renderAt('/budget/expenses/e1');
    const history = within(await screen.findByRole('region', { name: 'History' }));
    const changes = history.getAllByRole('listitem').map((item) => item.textContent);
    expect(changes).toContainEqual(
      expect.stringMatching(/^Category Groceries → Groceries.*70\.00.*, Health.*30\.00/),
    );
    expect(changes).toContainEqual(expect.stringMatching(/^Shop or seller .* → Lidl$/));
  });

  it('starts the next expense without the split and the merchant', async () => {
    const dialog = within(await openAddForm());
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '10');
    await userEvent.type(dialog.getByRole('textbox', { name: /Shop or seller/ }), 'Lidl');
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    for (const field of dialog.getAllByLabelText(/, amount in PLN$/))
      await userEvent.type(field, '5');
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: 'Save and add another' })).toBeEnabled();
    });
    await userEvent.click(dialog.getByRole('button', { name: 'Save and add another' }));

    await dialog.findByText(/^Added 10\.00 PLN/);
    expect(dialog.getByRole('radio', { name: 'Groceries' })).toBeChecked();
    expect(dialog.getByRole('textbox', { name: /Shop or seller/ })).toHaveValue('');
  });

  it('shows the lines and the merchant in the details, and all categories in the list', async () => {
    server.use(http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(splitExpense)));
    const { unmount } = renderAt('/budget/expenses/e1');
    const details = within(await screen.findByRole('region', { name: 'Details' }));
    expect(details.getByText('Lidl')).toBeVisible();
    expect(details.getAllByRole('listitem').map((line) => line.textContent)).toEqual([
      expect.stringMatching(/^Groceries.*70\.00/),
      expect.stringMatching(/^Health.*30\.00/),
    ]);
    unmount();

    listItems = [splitExpense];
    renderAt('/budget/expenses');
    expect((await screen.findAllByText(/Groceries, Health/))[0]).toBeVisible();
  });
});

describe('Scan a receipt', () => {
  const receipt = {
    total: '42.50',
    occurredOn: '2026-10-05',
    merchant: 'Lidl',
    category: 'Health',
    foreignCurrency: null,
  };
  const photo = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' });
  const sent = vi.fn();
  const saved = vi.fn();
  let answer: () => Response | Promise<Response>;

  beforeEach(() => {
    sent.mockClear();
    saved.mockClear();
    downscale.mockReset();
    downscale.mockResolvedValue({
      ok: true,
      image: { mediaType: 'image/jpeg', data: 'eA==', previewUrl: 'blob:x' },
    });
    URL.revokeObjectURL = vi.fn();
    answer = () => HttpResponse.json(receipt);
    server.use(
      http.get(`${BASE}/api/assistant`, () =>
        HttpResponse.json({ provider: 'Fake', images: true }),
      ),
      http.post(`${BASE}/api/assistant/receipts`, async ({ request }) => {
        sent(await request.json());
        return answer();
      }),
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        saved(await request.json());
        return HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
  });

  async function openForm() {
    const dialog = within(await openAddForm());
    await dialog.findByRole('button', { name: 'Scan a receipt' });
    return dialog;
  }
  const scan = (dialog: BoundFunctions<typeof queries>) =>
    userEvent.upload(dialog.getByLabelText('Photo of the receipt'), photo);
  const amountOf = (dialog: BoundFunctions<typeof queries>) =>
    dialog.getByLabelText('Amount (PLN)');
  const merchantOf = (dialog: BoundFunctions<typeof queries>) =>
    dialog.getByRole('textbox', { name: /Shop or seller/ });

  it('fills the form, so that only Save is left', async () => {
    const dialog = await openForm();
    await scan(dialog);

    await dialog.findByText('Filled in from the receipt. Check it before you save.');
    expect(sent).toHaveBeenCalledWith({ mediaType: 'image/jpeg', data: 'eA==' });
    expect(amountOf(dialog)).toHaveValue('42.50');
    expect(dialog.queryByText(/Not read from the receipt/)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(dialog.getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(saved).toHaveBeenCalledTimes(1);
    });
    expect(saved.mock.calls[0]?.[0]).toMatchObject({
      amount: '42.50',
      occurredOn: '2026-10-05',
      merchant: 'Lidl',
      category: 'Health',
      lines: null,
    });
  });

  it('marks what was not read until it is changed, also after an earlier photo', async () => {
    const dialog = await openForm();
    await scan(dialog);
    await dialog.findByText(/^Filled in/);
    answer = () => HttpResponse.json({ ...receipt, total: null, merchant: null, category: 'Gone' });
    await scan(dialog);

    await waitFor(() => {
      expect(dialog.getAllByText('Not read from the receipt. Check it.')).toHaveLength(3);
    });
    expect(amountOf(dialog)).toHaveValue('');
    expect(merchantOf(dialog)).toHaveValue('');
    expect(dialog.getByRole('radio', { name: 'Groceries' })).toBeChecked();
    expect(dialog.getByRole('group', { name: 'Category' })).toHaveAccessibleDescription(
      'Not read from the receipt. Check it.',
    );
    await userEvent.type(amountOf(dialog), '7');
    expect(dialog.getAllByText('Not read from the receipt. Check it.')).toHaveLength(2);
  });

  it.each([
    ['Use the receipt', '42.50', 'Lidl'],
    ['Keep mine', '40', 'Biedronka'],
  ])('asks before it replaces typed values: %s', async (choice, amount, merchant) => {
    const dialog = await openForm();
    await userEvent.type(amountOf(dialog), '40');
    await userEvent.type(merchantOf(dialog), 'Biedronka');
    await scan(dialog);

    await dialog.findByText('The receipt says something else than you entered:');
    expect(amountOf(dialog)).toHaveValue('40');
    expect(merchantOf(dialog)).toHaveValue('Biedronka');
    expect(dialog.getByRole('radio', { name: 'Health' })).toBeChecked();
    expect(dialog.getByText('Amount: 42.50')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: choice }));

    expect(amountOf(dialog)).toHaveValue(amount);
    expect(merchantOf(dialog)).toHaveValue(merchant);
    expect(dialog.queryByText(/something else/)).not.toBeInTheDocument();
  });

  it('does not ask about a typed value that the receipt confirms, and leaves a split alone', async () => {
    const dialog = await openForm();
    await userEvent.type(amountOf(dialog), '42,5');
    await userEvent.click(dialog.getByRole('radio', { name: 'Transport' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    await scan(dialog);

    await dialog.findByText(/^Filled in/);
    expect(dialog.queryByText(/something else/)).not.toBeInTheDocument();
    expect(amountOf(dialog)).toHaveValue('42,5');
    expect(dialog.getByLabelText('Category 1')).toHaveValue('Transport');
  });

  it('stops asking about the category once the expense is split', async () => {
    const dialog = await openForm();
    await userEvent.click(dialog.getByRole('radio', { name: 'Transport' }));
    await scan(dialog);
    expect(await dialog.findByText('Category: Health')).toBeVisible();

    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));

    expect(dialog.queryByText(/something else/)).not.toBeInTheDocument();
  });

  it('checks the lines of a split again with the amount of the receipt', async () => {
    const dialog = await openForm();
    await userEvent.type(amountOf(dialog), '50');
    await userEvent.click(dialog.getByRole('button', { name: 'Split across categories' }));
    await userEvent.selectOptions(dialog.getByLabelText('Category 2'), 'Health');
    await userEvent.type(dialog.getByLabelText('Groceries, amount in PLN'), '40');
    await userEvent.type(dialog.getByLabelText('Health, amount in PLN'), '2,50');
    await userEvent.click(dialog.getByRole('button', { name: SAVE }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('7.50 PLN left to assign.');

    await scan(dialog);
    await userEvent.click(await dialog.findByRole('button', { name: 'Use the receipt' }));

    await waitFor(() => {
      expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(dialog.getByText('Everything is assigned.')).toBeVisible();
  });

  it('says that the receipt is in another currency', async () => {
    answer = () => HttpResponse.json({ ...receipt, total: null, foreignCurrency: 'EUR' });
    const dialog = await openForm();
    await scan(dialog);

    expect(
      await dialog.findByText('The receipt is in EUR. Enter the amount in PLN.'),
    ).toBeVisible();
    expect(merchantOf(dialog)).toHaveValue('Lidl');
  });

  it.each([
    [503, /The receipt could not be read\. Try again/],
    [429, /reached the assistant limit/],
  ])('leaves the form usable when the scan fails with %i', async (status, message) => {
    answer = () => new HttpResponse(null, { status });
    const dialog = await openForm();
    await userEvent.type(amountOf(dialog), '40');
    await scan(dialog);

    expect(await dialog.findByText(message)).toBeVisible();
    expect(amountOf(dialog)).toHaveValue('40');
    expect(dialog.getByRole('button', { name: 'Scan a receipt' })).toBeEnabled();
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: SAVE })).toBeEnabled();
    });
  });

  it('says that a photo cannot be used without sending it', async () => {
    downscale.mockResolvedValue({ ok: false, reason: 'unreadable' });
    const dialog = await openForm();
    await scan(dialog);

    expect(await dialog.findByText('The image could not be read.')).toBeVisible();
    expect(sent).not.toHaveBeenCalled();
  });

  it('says that nothing was read', async () => {
    answer = () =>
      HttpResponse.json({
        total: null,
        occurredOn: null,
        merchant: null,
        category: null,
        foreignCurrency: null,
      });
    const dialog = await openForm();
    await scan(dialog);

    expect(await dialog.findByText(/^Nothing could be read from this photo/)).toBeVisible();
  });

  it('never fills the next expense with the receipt of the one just saved', async () => {
    let finish: () => void = () => undefined;
    answer = () =>
      new Promise((resolve) => {
        finish = () => {
          resolve(HttpResponse.json(receipt));
        };
      });
    const dialog = await openForm();
    await userEvent.type(amountOf(dialog), '10');
    await scan(dialog);
    await waitFor(() => {
      expect(sent).toHaveBeenCalledTimes(1);
    });
    const next = dialog.getByRole('button', { name: 'Save and add another' });
    await waitFor(() => {
      expect(next).toBeEnabled();
    });
    await userEvent.click(next);
    await dialog.findByText(/^Added 10\.00 PLN/);
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(amountOf(dialog)).toHaveValue('');
    expect(merchantOf(dialog)).toHaveValue('');
    expect(dialog.getByRole('button', { name: 'Scan a receipt' })).toBeEnabled();
  });

  it.each([
    ['the assistant is off', () => new HttpResponse(null, { status: 404 })],
    ['its model takes no photos', () => HttpResponse.json({ provider: 'Fake', images: false })],
  ])('hides the button while %s', async (_, status) => {
    server.use(http.get(`${BASE}/api/assistant`, status));
    const dialog = within(await openAddForm());
    await waitFor(() => {
      expect(client.getQueryState(['assistant', 'status'])?.status).toBe('success');
    });
    expect(dialog.queryByRole('button', { name: 'Scan a receipt' })).not.toBeInTheDocument();
  });

  it('offers no scan in a correction', async () => {
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() => {
      expect(client.getQueryState(['assistant', 'status'])?.status).toBe('success');
    });
    expect(dialog.queryByRole('button', { name: 'Scan a receipt' })).not.toBeInTheDocument();
  });
});

describe('Submission failures and retries', () => {
  it('keeps the input and reuses the request ID on a retry of the same data', async () => {
    const ids: string[] = [];
    let attempts = 0;
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        ids.push(((await request.json()) as { clientRequestId: string }).clientRequestId);
        attempts += 1;
        return attempts === 1
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 });
      }),
    );
    const dialog = await openAddForm();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '20');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await within(dialog).findByText('Could not save. Your input is kept — try again.');
    expect(within(dialog).getByLabelText('Amount (PLN)')).toHaveValue('20');

    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(ids).toHaveLength(2);
    });
    expect(ids[1]).toBe(ids[0]);
  });

  it('says that the permission is missing when the save is refused', async () => {
    server.use(
      http.post(`${BASE}/api/budget/expenses`, () => new HttpResponse(null, { status: 403 })),
    );
    const dialog = await openAddForm();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '20');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));

    await within(dialog).findByText('You do not have permission to do this.');
    expect(within(dialog).queryByText(/try again/)).not.toBeInTheDocument();
  });

  it('starts a new request ID when the data changed after a failure', async () => {
    const ids: string[] = [];
    server.use(
      http.post(`${BASE}/api/budget/expenses`, async ({ request }) => {
        ids.push(((await request.json()) as { clientRequestId: string }).clientRequestId);
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const dialog = await openAddForm();
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '20');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await within(dialog).findByText(/Your input is kept/);
    await userEvent.type(within(dialog).getByLabelText('Amount (PLN)'), '5');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(ids).toHaveLength(2);
    });
    expect(ids[1]).not.toBe(ids[0]);
  });
});

describe('Expense list', () => {
  it('groups rows by day with the server day total, description first, and voided rows', async () => {
    listItems = [
      { ...expense, id: 'e1', occurredOn: '2026-10-02', description: 'Weekly shop' },
      {
        ...expense,
        id: 'e2',
        occurredOn: '2026-10-02',
        isVoided: true,
        description: null,
        paidByPersonId: null,
        paidByDisplayName: null,
        shares: [],
      },
    ];
    renderAt('/budget/expenses');
    await screen.findByText('Weekly shop');
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    // The day total is the server's, not a sum of the loaded rows.
    expect(screen.getByText('120.00')).toBeInTheDocument();
    expect(screen.getByText(/household account/)).toBeInTheDocument();
    expect(screen.getByText('Voided')).toBeInTheDocument();
    expect(screen.queryByText(/recorded by/i)).not.toBeInTheDocument();
  });

  it('shows full-filter totals from the server, not the loaded page', async () => {
    listItems = [expense];
    renderAt('/budget/expenses');
    const totals = (await screen.findByText(/1 expense ·/)).closest('p');
    expect(totals).toHaveTextContent('1 expense · 150.00 total · your share of split costs 50.00');
  });

  it('scopes to the month and moves between months', async () => {
    renderAt('/budget/expenses');
    await screen.findByText('No expenses yet');
    expect(listParams.at(-1)?.get('from')).toBe(`${currentMonth()}-01`);
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => {
      expect(listParams.at(-1)?.get('from')).toBe(`${shiftMonth(currentMonth(), -1)}-01`);
    });
  });

  it('sends search and filters to the server and shows a distinct filtered-empty state', async () => {
    renderAt('/budget/expenses');
    await screen.findByText('No expenses yet');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Health');
    await screen.findByText('No matching expenses');
    expect(listParams.at(-1)?.get('category')).toBe('Health');
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search by note or amount' }),
      'milk',
    );
    await waitFor(() => {
      expect(listParams.at(-1)?.get('search')).toBe('milk');
    });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show voided expenses' }));
    await waitFor(() => {
      expect(listParams.at(-1)?.get('includeVoided')).toBe('true');
    });
  });

  it('searches every month, from the box or from an empty result', async () => {
    renderAt('/budget/expenses');
    await screen.findByText('No expenses yet');
    const search = screen.getByRole('searchbox', { name: 'Search by note or amount' });
    await userEvent.type(search, 'milk');
    await userEvent.click(await screen.findByRole('button', { name: 'Search all months' }));

    await waitFor(() => {
      expect(Object.fromEntries(listParams.at(-1) ?? [])).toEqual({
        page: '1',
        pageSize: '25',
        scope: 'shared',
        search: 'milk',
      });
    });
    expect(search).toHaveFocus();
    expect(screen.getByRole('checkbox', { name: 'All months' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Search all months' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'All months' }));
    await waitFor(() => {
      expect(listParams.at(-1)?.get('from')).toBe(`${currentMonth()}-01`);
    });
  });

  it('names the year of a day from another year', async () => {
    listItems = [{ ...expense, occurredOn: '2020-03-04' }];
    renderAt('/budget/expenses?months=all');
    expect(await screen.findByRole('heading', { name: /4 Mar 2020$/ })).toBeInTheDocument();
  });

  it('clears every filter at once and keeps the month and the scope', async () => {
    renderAt(
      '/budget/expenses?month=2025-11&scope=personal&category=Health&envelope=a2&voided=1&search=milk&page=2',
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));

    await waitFor(() => {
      expect(Object.fromEntries(listParams.at(-1) ?? [])).toEqual({
        from: '2025-11-01',
        to: '2025-11-30',
        page: '1',
        pageSize: '25',
        scope: 'personal',
      });
    });
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('offers retry when loading fails', async () => {
    listStatus = 500;
    renderAt('/budget/expenses');
    await screen.findByText(/The server could not load this data/);
    expect(screen.queryByText('No expenses yet')).not.toBeInTheDocument();
  });
});

describe('Expense list state in the address', () => {
  function renderRouter(path: string) {
    const router = createMemoryRouter(
      [
        {
          path: '/budget',
          Component: BudgetLayout,
          children: [
            { path: 'expenses', Component: ExpensesPage },
            { path: 'expenses/:id', Component: ExpenseDetailPage },
          ],
        },
      ],
      { initialEntries: [path] },
    );
    const Wrapper = createWrapper(client);
    render(
      <Wrapper>
        <HouseholdStateContext value={{ ...household }}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </HouseholdStateContext>
      </Wrapper>,
    );
    return router;
  }

  it('never calls a page past the end an empty list', async () => {
    server.use(
      http.get(`${BASE}/api/budget/expenses`, async ({ request }) => {
        const asked = new URL(request.url).searchParams.get('page');
        if (asked === '1') await delay(100);
        return HttpResponse.json({
          ...page(asked === '1' ? [expense] : []),
          totalCount: 25,
        });
      }),
    );
    const router = renderRouter('/budget/expenses?page=99999999999');

    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(screen.queryByText('No expenses yet')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(await screen.findByRole('link', { name: /Groceries/ })).toBeInTheDocument();
  });

  it('goes back to the last page that has rows', async () => {
    server.use(
      http.get(`${BASE}/api/budget/expenses`, ({ request }) => {
        const asked = new URL(request.url).searchParams.get('page');
        return HttpResponse.json({
          ...page(asked === '1' ? [expense] : []),
          totalCount: 25,
        });
      }),
    );
    const router = renderRouter('/budget/expenses?page=2');

    expect(await screen.findByRole('link', { name: /Groceries/ })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('keeps the caret in place while typing in the middle of the search', async () => {
    renderRouter('/budget/expenses?search=milk');
    const box = await screen.findByRole<HTMLInputElement>('searchbox', {
      name: 'Search by note or amount',
    });
    // Outside act, as in a browser: act would apply a deferred address change at once.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    try {
      // Past React's own value tracker, as a keystroke would.
      Reflect.set(HTMLInputElement.prototype, 'value', 'mixlk', box);
      box.setSelectionRange(3, 3);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(box.value).toBe('mixlk');
      expect(box.selectionStart).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps month and filters when going back from an expense, by Back or breadcrumb', async () => {
    listItems = [expense];
    const router = renderRouter('/budget/expenses');
    await userEvent.click(await screen.findByRole('button', { name: 'Previous month' }));
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Health');
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search by note or amount' }),
      'milk',
    );
    const search = router.state.location.search;
    expect(new URLSearchParams(search).get('month')).toBe(shiftMonth(currentMonth(), -1));

    await userEvent.click(await screen.findByRole('link', { name: /Groceries/ }));
    await screen.findByRole('heading', { level: 1, name: 'Groceries' });
    await act(() => router.navigate(-1));
    expect(await screen.findByLabelText('Category')).toHaveValue('Health');
    expect(screen.getByRole('searchbox', { name: 'Search by note or amount' })).toHaveValue('milk');

    await userEvent.click(await screen.findByRole('link', { name: /Groceries/ }));
    await userEvent.click(await screen.findByRole('link', { name: 'Expenses' }));
    expect(router.state.location.search).toBe(search);
  });

  it("has the same shared/mine choice as the overview, with only that side's envelopes", async () => {
    renderAt('/budget/expenses');
    await screen.findByRole('option', { name: shared.name });
    expect(listParams.at(-1)?.get('scope')).toBe('shared');
    expect(screen.queryByRole('option', { name: mine.name })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Envelope'), shared.name);

    await userEvent.click(screen.getByRole('radio', { name: 'Just mine' }));
    await waitFor(() => {
      expect(listParams.at(-1)?.get('scope')).toBe('personal');
    });
    // The shared envelope does not carry over to the other side.
    expect(listParams.at(-1)?.has('accountId')).toBe(false);
    expect(screen.getByRole('option', { name: mine.name })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: shared.name })).not.toBeInTheDocument();
  });

  it.each([
    { language: 'en', own: 'Just mine', theirs: "Just Sam's", whose: 'Whose spending' },
    { language: 'pl', own: 'Tylko moje', theirs: 'Tylko: Sam', whose: 'Czyje wydatki' },
  ])(
    'names the managed member on the switch while their spending is shown ($language)',
    async ({ language, own, theirs, whose }) => {
      await i18n.changeLanguage(language);
      try {
        renderAt('/budget/expenses?scope=personal&owner=kid');

        expect(await screen.findByRole('radio', { name: theirs })).toBeChecked();
        expect(screen.queryByRole('radio', { name: own })).not.toBeInTheDocument();

        await userEvent.selectOptions(screen.getByLabelText(whose), '');

        expect(await screen.findByRole('radio', { name: own })).toBeChecked();
        expect(screen.queryByRole('radio', { name: theirs })).not.toBeInTheDocument();
      } finally {
        await i18n.changeLanguage('en');
      }
    },
  );

  it('shows a child their own expenses, whatever the address says', async () => {
    household.myRole = 'Child';
    renderAt('/budget/expenses?scope=shared&owner=kid');
    await screen.findByText('No expenses yet');
    expect(listParams.at(-1)?.get('scope')).toBe('personal');
    expect(listParams.at(-1)?.has('ownerPersonId')).toBe(false);
    expect(screen.queryByRole('radio', { name: 'Shared' })).not.toBeInTheDocument();
  });

  it('restores month, filters and page from the address', async () => {
    // Enough rows for a second page: an empty page past the end would be left for the last one.
    server.use(
      http.get(`${BASE}/api/budget/expenses`, ({ request }) => {
        listParams.push(new URL(request.url).searchParams);
        return HttpResponse.json({ ...page([]), totalCount: 100 });
      }),
    );
    renderAt(
      '/budget/expenses?month=2025-11&page=2&pageSize=50&category=Health&envelope=' +
        'a1&voided=1&search=milk',
    );
    await screen.findByText('No matching expenses');
    expect(Object.fromEntries(listParams.at(-1) ?? [])).toEqual({
      from: '2025-11-01',
      to: '2025-11-30',
      page: '2',
      pageSize: '50',
      scope: 'shared',
      category: 'Health',
      accountId: 'a1',
      includeVoided: 'true',
      search: 'milk',
    });
  });

  it('falls back to the defaults for values it cannot read', async () => {
    renderAt(
      '/budget/expenses?month=2025-13&page=-1&pageSize=7&category=Nope&envelope=x&voided=yes',
    );
    await screen.findByText('No expenses yet');
    expect(Object.fromEntries(listParams.at(-1) ?? [])).toEqual({
      from: `${currentMonth()}-01`,
      to: monthEnd(currentMonth()),
      page: '1',
      pageSize: '25',
      scope: 'shared',
    });
  });
});

describe('Expense detail', () => {
  it('shows who pays what, details and the revision timeline', async () => {
    renderAt('/budget/expenses/e1');
    await screen.findByRole('heading', { level: 1, name: 'Groceries' });
    expect(screen.getByText('Recorded by')).toBeInTheDocument();
    expect(screen.getByText(/Bea paid\. You owe Bea/)).toBeInTheDocument();
    const history = screen.getByRole('region', { name: 'History' });
    expect(within(history).getByText(/Added by you/)).toBeInTheDocument();
  });

  it('writes its dates in Polish, those of a correction included', async () => {
    const [first] = expense.history;
    const moved = {
      ...expense,
      occurredOn: '2026-12-15',
      history: [
        first,
        {
          ...first,
          revisionNumber: 2,
          operation: 'Update',
          snapshot: { ...first?.snapshot, occurredOn: '2026-12-15' },
        },
      ],
    };
    server.use(http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(moved)));
    await i18n.changeLanguage('pl');
    try {
      renderAt('/budget/expenses/e1');
      const history = await screen.findByRole('region', { name: 'Historia' });

      expect(history).toHaveTextContent('1 paź 2026 → 15 gru 2026');
      expect(screen.getByText('15 gru 2026', { selector: 'dd' })).toBeInTheDocument();
      expect(screen.getByText(/Everyday · 15 gru 2026$/)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/2026-\d\d/);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('names a bank statement as the source of an imported expense', async () => {
    const [first] = expense.history;
    const imported = { ...expense, history: [{ ...first, operation: 'Import' }] };
    server.use(http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(imported)));
    renderAt('/budget/expenses/e1');
    const history = await screen.findByRole('region', { name: 'History' });
    expect(within(history).getByText(/Imported from a bank statement by you/)).toBeInTheDocument();
  });

  it('shows only the changed fields of a correction, newest first', async () => {
    const [first] = expense.history;
    const corrected = {
      ...expense,
      amount: '120.00',
      history: [
        first,
        {
          ...first,
          revisionNumber: 2,
          operation: 'Update',
          reason: 'typo',
          snapshot: {
            ...first?.snapshot,
            amount: '120.00',
            shares: [
              { personId: 'me', personDisplayName: 'Alex', amount: '60.00' },
              { personId: 'bea', personDisplayName: 'Bea', amount: '60.00' },
            ],
          },
        },
      ],
    };
    server.use(http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(corrected)));
    renderAt('/budget/expenses/e1');
    const history = await screen.findByRole('region', { name: 'History' });
    expect(within(history).getByText(/Corrected by you/)).toBeInTheDocument();
    expect(within(history).getByText('“typo”')).toBeInTheDocument();
    expect(within(history).getByText(/Each share/)).toBeInTheDocument();
  });

  it('fills in and names amounts with a decimal comma in Polish, and sends a point', async () => {
    const update = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () =>
        HttpResponse.json({ ...expense, amount: '1234.50' }),
      ),
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        update(await request.json());
        return HttpResponse.json({ expenseId: 'e1', revision: 2, created: false });
      }),
    );
    await i18n.changeLanguage('pl');
    try {
      renderAt('/budget/expenses/e1');
      await userEvent.click(await screen.findByRole('button', { name: 'Popraw' }));
      const dialog = await screen.findByRole('dialog');
      const amount = within(dialog).getByLabelText('Kwota (PLN)');
      expect(amount).toHaveValue('1234,50');
      expect(amount).toHaveAttribute('placeholder', '0,00');

      await userEvent.type(within(dialog).getByLabelText('Powód'), 'test');
      const save = await within(dialog).findByRole('button', { name: /^Zapisz 1\s234,50$/ });
      await waitFor(() => {
        expect(save).toBeEnabled();
      });
      await userEvent.click(save);
      await waitFor(() => {
        expect(update).toHaveBeenCalledTimes(1);
      });
      expect(update.mock.calls[0]?.[0]).toMatchObject({ amount: '1234.50' });
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('moves a corrected expense between shared envelopes and offers no personal one', async () => {
    const update = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () =>
        HttpResponse.json({
          items: [shared, mine, account('a3', 'Holidays', 'Household')],
          totalCount: 3,
          page: 1,
          pageSize: 100,
        }),
      ),
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        update(await request.json());
        return HttpResponse.json({ expenseId: 'e1', revision: 2, created: false });
      }),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog');
    const envelope = within(dialog).getByRole('combobox', { name: /Envelope/ });
    expect(
      within(envelope)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Everyday · shared', 'Holidays · shared']);
    await userEvent.selectOptions(envelope, 'a3');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'wrong envelope');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });
    expect(update.mock.calls[0]?.[0]).toMatchObject({ accountId: 'a3' });
  });

  it('names both envelopes when a correction moved the expense', async () => {
    const [first] = expense.history;
    const moved = {
      ...expense,
      history: [
        { ...first, snapshot: { ...first?.snapshot, accountId: 'a2' } },
        {
          ...first,
          revisionNumber: 2,
          operation: 'Update',
          reason: 'moved',
          snapshot: { ...first?.snapshot, accountId: 'a1' },
        },
      ],
    };
    server.use(http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(moved)));
    renderAt('/budget/expenses/e1');
    const history = await screen.findByRole('region', { name: 'History' });
    await waitFor(() => {
      expect(history).toHaveTextContent('Envelope Mine → Everyday');
    });
  });

  it('keeps Void in its own row, away from Correct', async () => {
    renderAt('/budget/expenses/e1');
    const row = await screen.findByRole('region', { name: 'Void this expense' });
    expect(within(row).getByRole('button', { name: 'Void' })).toBeInTheDocument();
  });

  it('says above a complete list that only the envelopes are missing', async () => {
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () => new HttpResponse(null, { status: 500 })),
    );
    renderAt('/budget/expenses');
    expect(await screen.findByRole('button', { name: 'Retry: Envelopes' })).toBeInTheDocument();
  });

  it('says that the envelope names are missing instead of leaving them blank', async () => {
    let status = 500;
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () =>
        status === 200
          ? HttpResponse.json({ items: [shared], totalCount: 1, page: 1, pageSize: 100 })
          : new HttpResponse(null, { status }),
      ),
    );
    renderAt('/budget/expenses/e1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Envelopes');
    expect(screen.getByText('—')).toBeInTheDocument();

    status = 200;
    await userEvent.click(screen.getByRole('button', { name: 'Retry: Envelopes' }));
    expect(await screen.findByText('Everyday')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says that an unknown expense was not found and links back to the list', async () => {
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () => new HttpResponse(null, { status: 404 })),
    );
    renderAt('/budget/expenses/e1');

    expect(await screen.findByRole('heading', { name: 'Expense not found' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses',
    );
  });

  it('leads back from an unknown expense to the list with its filters', async () => {
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () => new HttpResponse(null, { status: 404 })),
    );
    renderAt('/budget/expenses/e1', { from: '?month=2026-09&scope=personal' });

    expect(await screen.findByRole('link', { name: 'Back to expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?month=2026-09&scope=personal',
    );
  });

  it('corrects with a reason and the expected revision, excluding itself from duplicate hints', async () => {
    const update = vi.fn();
    server.use(
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        update(await request.json());
        return HttpResponse.json({ expenseId: 'e1', revision: 2, created: false });
      }),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText('Amount (PLN)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '60');
    await waitFor(() => {
      expect(listParams.some((p) => p.get('excludeId') === 'e1')).toBe(true);
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await within(dialog).findByText('Enter a reason.');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'typo');
    window.localStorage.setItem('home-system-budget-envelope:me', 'a2');
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
    // A correction says nothing about where the next expense goes.
    expect(window.localStorage.getItem('home-system-budget-envelope:me')).toBe('a2');
    expect(update.mock.calls[0]?.[0]).toMatchObject({
      expectedRevision: 1,
      reason: 'typo',
      amount: '60',
      paidByPersonId: 'bea',
      participantIds: ['me', 'bea'],
    });
  });

  it.each([
    ['the date, above the reason', 'Purchase date', ['Purchase date']],
    ['the amount, above the date', 'Amount (PLN)', ['Amount (PLN)', 'Purchase date']],
  ])('puts the focus on the first invalid field of a correction: %s', async (_, first, cleared) => {
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog');
    for (const label of cleared) await userEvent.clear(within(dialog).getByLabelText(label));
    const save = within(dialog).getByRole('button', { name: /^Save/ });
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
    await userEvent.click(save);

    await within(dialog).findByText('Enter a reason.');
    expect(within(dialog).getByLabelText(first)).toHaveFocus();
  });

  it('keeps the changed fields on a correction conflict and shows the latest of the others', async () => {
    let stored: Record<string, unknown> = expense;
    const update = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(stored)),
      http.put(`${BASE}/api/budget/expenses/e1`, async ({ request }) => {
        const body = (await request.json()) as { expectedRevision: number };
        update(body);
        return body.expectedRevision === 2
          ? HttpResponse.json({ expenseId: 'e1', revision: 3, created: false })
          : new HttpResponse(null, { status: 409 });
      }),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog');
    const what = within(dialog).getByRole('textbox', { name: /What for/ });
    await userEvent.clear(what);
    await userEvent.type(what, 'Mine');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'typo');

    stored = { ...expense, revision: 2, amount: '77.00', description: 'Theirs' };
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await within(dialog).findByText(/Someone else changed this expense/);
    expect(what).toHaveValue('Mine');
    expect(within(dialog).getByLabelText('Reason')).toHaveValue('typo');
    expect(within(dialog).getByLabelText(/Amount/)).toHaveValue('77.00');

    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        expectedRevision: 2,
        amount: '77.00',
        description: 'Mine',
        reason: 'typo',
      }),
    );
  });

  it('says that the expense was voided meanwhile when the server refuses the correction', async () => {
    let stored: Record<string, unknown> = expense;
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () => HttpResponse.json(stored)),
      http.put(`${BASE}/api/budget/expenses/e1`, () => new HttpResponse(null, { status: 422 })),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Correct' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'typo');
    stored = { ...expense, revision: 2, isVoided: true };
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    expect(await within(dialog).findByText(/Someone else voided this expense/)).toBeVisible();
    expect(within(dialog).getByLabelText('Reason')).toHaveValue('typo');
  });

  it('asks before Cancel discards a new expense, and not when nothing was typed', async () => {
    renderAt('/budget/expenses');
    const add = await screen.findByRole('button', { name: 'Add expense' });
    await userEvent.click(add);
    await screen.findByLabelText(/Amount/);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await userEvent.click(add);
    await userEvent.type(await screen.findByLabelText(/Amount/), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/Amount/)).toHaveValue('12');

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('voids with a required reason', async () => {
    const voided = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/expenses/e1/void`, async ({ request }) => {
        voided(await request.json());
        return HttpResponse.json({ expenseId: 'e1', revision: 2, created: false });
      }),
    );
    renderAt('/budget/expenses/e1');
    await userEvent.click(await screen.findByRole('button', { name: 'Void' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Void expense' }));
    await within(dialog).findByText('Enter a reason.');
    expect(voided).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'duplicate');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Void expense' }));
    await waitFor(() => {
      expect(voided).toHaveBeenCalledTimes(1);
    });
    expect(voided.mock.calls[0]?.[0]).toMatchObject({ expectedRevision: 1, reason: 'duplicate' });
  });

  it('offers no actions on a voided expense', async () => {
    server.use(
      http.get(`${BASE}/api/budget/expenses/e1`, () =>
        HttpResponse.json({ ...expense, isVoided: true }),
      ),
    );
    renderAt('/budget/expenses/e1');
    await screen.findByRole('heading', { name: /Groceries/ });
    expect(screen.queryByRole('button', { name: 'Correct' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument();
  });
});

describe('Closing the form that ?add=1 opened', () => {
  async function openFromAddress() {
    const router = createMemoryRouter(
      [
        {
          element: (
            <>
              <LeaveGuard />
              <Outlet />
            </>
          ),
          children: [
            {
              path: '/budget',
              Component: BudgetLayout,
              children: [{ path: 'expenses', Component: ExpensesPage }],
            },
            { path: '/other', element: <h1>Other page</h1> },
          ],
        },
      ],
      { initialEntries: ['/budget/expenses', '/budget/expenses?add=1'], initialIndex: 1 },
    );
    const Wrapper = createWrapper(client);
    render(
      <Wrapper>
        <HouseholdStateContext value={{ ...household }}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </HouseholdStateContext>
      </Wrapper>,
    );
    const dialog = await screen.findByRole('dialog');
    const amount = await within(dialog).findByLabelText('Amount (PLN)');
    return { router, dialog, amount };
  }

  function expectClosed(router: ReturnType<typeof createMemoryRouter>) {
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  }

  it.each([
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['the X', () => userEvent.click(screen.getByRole('button', { name: 'Close' }))],
  ])('asks only once after %s', async (_, close) => {
    const { router, amount } = await openFromAddress();
    await userEvent.type(amount, '5');
    await close();
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expectClosed(router);
  });

  it('asks only once after Back', async () => {
    const { router, amount } = await openFromAddress();
    await userEvent.type(amount, '5');
    await act(() => router.navigate(-1));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expectClosed(router);
    expect(router.state.location.pathname).toBe('/budget/expenses');
  });

  it('keeps the input on Keep editing', async () => {
    const { router, amount } = await openFromAddress();
    await userEvent.type(amount, '5');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(amount).toHaveValue('5');
    expect(router.state.location.search).toBe('?add=1');
  });

  it.each(['/other', '/budget/expenses'])(
    'still asks before going to %s with input in the form',
    async (to) => {
      const { router, amount } = await openFromAddress();
      await userEvent.type(amount, '5');
      await act(() => router.navigate(to));
      await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
      expect(amount).toHaveValue('5');
      expect(router.state.location.search).toBe('?add=1');
    },
  );

  it('closes without a question from Cancel in the hint about a similar expense', async () => {
    listItems = [expense];
    const { router, dialog, amount } = await openFromAddress();
    await userEvent.type(amount, '100');
    const found = await within(dialog).findByText('1 similar expense already exists');
    const hint = found.parentElement;
    if (!hint) throw new Error('the hint has no container');
    await userEvent.click(within(hint).getByRole('button', { name: 'Cancel' }));
    expectClosed(router);
  });

  it('closes without a question after a save', async () => {
    server.use(
      http.post(`${BASE}/api/budget/expenses`, () =>
        HttpResponse.json({ expenseId: 'new', revision: 1, created: true }, { status: 201 }),
      ),
    );
    const { router, dialog, amount } = await openFromAddress();
    await userEvent.type(amount, '5');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: SAVE })).toBeEnabled();
    });
    await userEvent.click(within(dialog).getByRole('button', { name: SAVE }));
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
    expectClosed(router);
  });
});
