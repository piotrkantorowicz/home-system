import { ToastProvider } from '@shared/context/ToastContext';
import { formatMonth } from '@shared/lib/format';
import i18n, { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';
import { currentMonth, shiftMonth } from '../lib/dates';

import BudgetPage from './BudgetPage';

import type { FakeHouseholdState } from '@/test/utils/householdState';

import { server } from '@/test/mocks/server';
import { clickAsSafari } from '@/test/utils/clickAsSafari';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

const household: FakeHouseholdState = {
  household: { id: 'h1' },
  myRole: 'Owner',
  myPersonId: 'me',
  members: [
    { personId: 'me', displayName: 'Alex', role: 'Owner', isManaged: false },
    { personId: 'kid', displayName: 'Sam', role: 'Child', isManaged: true },
  ],
};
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
const envelope = (over: Record<string, unknown>) => ({
  accountId: 'a1',
  name: 'Everyday',
  visibility: 'Household',
  ownerPersonId: null,
  isArchived: false,
  spent: '0.00',
  limit: null,
  limitRevision: null,
  remaining: null,
  isOverspent: false,
  ...over,
});

let client: QueryClient;
let envelopes: Record<string, unknown>[];
let summaryStatus: number;
let summaryParams: URLSearchParams[];
let settlement: { isSettled: boolean; suggestions: Record<string, unknown>[] };
let settlementCalls: number;
let expenseItems: Record<string, unknown>[];

const transfer = (from: string, to: string, toName = 'Ania', amount = '10.00') => ({
  fromPersonId: from,
  fromDisplayName: 'Alex',
  toPersonId: to,
  toDisplayName: toName,
  amount,
});
const expense = (over: Record<string, unknown>) => ({
  id: 'e',
  accountId: 'a1',
  amount: '1.00',
  category: 'Groceries',
  lines: [{ category: over.category ?? 'Groceries', amount: over.amount ?? '1.00' }],
  merchant: null,
  occurredOn: '2026-10-01',
  description: null,
  fundingSource: 'Individual',
  paidByPersonId: 'ania',
  paidByDisplayName: 'Ania',
  addedByPersonId: 'me',
  addedByDisplayName: 'Alex',
  revision: 1,
  createdAt: '2026-10-01T10:00:00Z',
  isVoided: false,
  shares: [{ personId: 'me', personDisplayName: 'Alex', amount: '0.50' }],
  ...over,
});

function ui(path = '/budget') {
  return (
    <HouseholdStateContext value={{ ...household }}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/budget" element={<BudgetLayout />}>
              <Route index element={<BudgetPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </HouseholdStateContext>
  );
}

// An envelope with no spending and no limit is out of sight until asked for.
const showEmpty = async () => {
  await userEvent.click(await screen.findByRole('button', { name: /^(Show|Pokaż) \d+/ }));
};

function renderPage(path?: string) {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <>{ui(path)}</>
    </Wrapper>,
  );
}

beforeEach(() => {
  initI18n([budgetModule]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  household.myRole = 'Owner';
  envelopes = [envelope({})];
  summaryStatus = 200;
  summaryParams = [];
  settlement = { isSettled: true, suggestions: [] };
  settlementCalls = 0;
  expenseItems = [];
  server.use(
    http.get(`${BASE}/api/budget`, () => HttpResponse.json({ id: 'b1', currency: 'PLN' })),
    http.get(`${BASE}/api/budget/summary`, ({ request }) => {
      summaryParams.push(new URL(request.url).searchParams);
      return summaryStatus === 200
        ? HttpResponse.json({
            month: '2026-10',
            scope: 'Shared',
            currency: 'PLN',
            totalSpent: '12.34',
            income: '5000.00',
            difference: '4987.66',
            envelopes,
            categories: [{ category: 'Groceries', spent: '2.34' }],
          })
        : new HttpResponse(null, { status: summaryStatus });
    }),
    http.get(`${BASE}/api/budget/expenses`, ({ request }) => {
      const accountId = new URL(request.url).searchParams.get('accountId');
      const items = expenseItems.filter((x) => !accountId || x.accountId === accountId);
      return HttpResponse.json({ items, totalCount: items.length, page: 1, pageSize: 5 });
    }),
    http.get(`${BASE}/api/budget/settlement`, () => {
      settlementCalls += 1;
      return HttpResponse.json({ currency: 'PLN', balances: [], ...settlement });
    }),
    http.get(`${BASE}/api/budget/accounts`, () =>
      HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 100 }),
    ),
  );
});

describe('Overview', () => {
  it.each([
    ['en', 'PLN', '12.34 PLN'],
    ['pl', 'EUR', '12,34 EUR'],
  ])('shows the main total with the budget currency in %s', async (lang, currency, total) => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, () =>
        HttpResponse.json({
          month: '2026-10',
          scope: 'Shared',
          currency,
          totalSpent: '12.34',
          envelopes: [],
          categories: [],
        }),
      ),
    );
    await i18n.changeLanguage(lang);
    try {
      renderPage();

      expect(await screen.findByText(total)).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('shows the server total, categories and the shared scope', async () => {
    renderPage();
    await screen.findByText('12.34 PLN');
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Shared', checked: true })).toBeInTheDocument();
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(summaryParams[0]?.get('scope')).toBe('shared');
    expect(summaryParams[0]?.get('month')).toBe(currentMonth());
  });

  it("compares the month's income with its spending and links to the same income", async () => {
    renderPage('/budget?month=2025-11&scope=personal');
    const figure = async (name: string) =>
      (await screen.findByText(name, { selector: 'dt' })).nextElementSibling;
    expect(await figure('Income')).toHaveTextContent(/^5.?000\.00$/);
    expect(await figure('Income minus spending')).toHaveTextContent(/^4.?987\.66$/);
    expect(screen.getByRole('link', { name: 'All income' })).toHaveAttribute(
      'href',
      '/budget/income?month=2025-11&scope=personal',
    );
  });

  it('restores month and scope from the address and links to the same month', async () => {
    renderPage('/budget?month=2025-11&scope=personal');
    expect(await screen.findByRole('radio', { name: 'Just mine', checked: true })).toBeVisible();
    expect(summaryParams[0]?.get('month')).toBe('2025-11');
    expect(summaryParams[0]?.get('scope')).toBe('personal');
    expect(await screen.findByRole('link', { name: 'All expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?month=2025-11&scope=personal',
    );
  });

  it('ignores a scope or owner from the address that a child may not use', async () => {
    household.myRole = 'Child';
    renderPage('/budget?month=junk&scope=shared&owner=kid');
    await screen.findByText('12.34 PLN');
    expect(summaryParams[0]?.get('month')).toBe(currentMonth());
    expect(summaryParams[0]?.get('scope')).toBe('personal');
    expect(summaryParams[0]?.has('ownerPersonId')).toBe(false);
  });

  it('shows "No limit" for a missing limit and a real remaining amount for zero', async () => {
    envelopes = [
      envelope({}),
      envelope({
        accountId: 'a2',
        name: 'Fun',
        limit: '0.00',
        limitRevision: 1,
        remaining: '0.00',
        isOverspent: false,
      }),
    ];
    renderPage();
    await screen.findByText('Fun');
    await showEmpty();
    expect(screen.getByText(/No limit/)).toBeInTheDocument();
    expect(screen.getAllByText('0.00 left').length).toBeGreaterThan(0);
    expect(screen.getByText('0.00 of 0.00')).toBeInTheDocument();
  });

  it('says "over the limit" in words, exactly, even against a zero limit', async () => {
    envelopes = [
      envelope({
        spent: '0.01',
        limit: '0.00',
        limitRevision: 1,
        remaining: '-0.01',
        isOverspent: true,
      }),
    ];
    renderPage();
    expect((await screen.findAllByText('↑ 0.01 over the limit')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Add expense' })).toBeEnabled();
  });

  it('offers no limit control on an archived envelope', async () => {
    envelopes = [envelope({ isArchived: true, spent: '1.00' })];
    renderPage();
    await screen.findByText('Archived');
    expect(screen.queryByRole('button', { name: /limit for/i })).not.toBeInTheDocument();
  });

  it('moves between months, across the year end, and asks the server for that month', async () => {
    renderPage();
    await screen.findByText('12.34 PLN');
    const shown = () => screen.getByRole('group', { name: 'Month' }).querySelector('p');
    const label = (delta: number) => formatMonth(shiftMonth(currentMonth(), delta), 'en');
    const asked = () => summaryParams.map((p) => p.get('month'));

    // The chart already holds six months, so clear and look for what the step newly needs.
    summaryParams = [];
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(shown()).toHaveTextContent(label(-1));
    await waitFor(() => {
      expect(asked()).toContain(shiftMonth(currentMonth(), -6));
    });

    summaryParams = [];
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(shown()).toHaveTextContent(label(1));
    await waitFor(() => {
      expect(asked()).toContain(shiftMonth(currentMonth(), 1));
    });
  });

  it('switches to just mine and can look at a managed member', async () => {
    renderPage();
    await screen.findByText('12.34 PLN');
    await userEvent.click(screen.getByRole('radio', { name: 'Just mine' }));
    await waitFor(() => {
      expect(summaryParams.at(-1)?.get('scope')).toBe('personal');
    });
    expect(summaryParams.at(-1)?.get('ownerPersonId')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Whose spending'), 'kid');
    await waitFor(() => {
      expect(summaryParams.at(-1)?.get('ownerPersonId')).toBe('kid');
    });
  });

  it.each([
    { language: 'en', own: 'Just mine', theirs: "Just Sam's", whose: 'Whose spending' },
    { language: 'pl', own: 'Tylko moje', theirs: 'Tylko: Sam', whose: 'Czyje wydatki' },
  ])(
    'names the managed member on the switch while their spending is shown ($language)',
    async ({ language, own, theirs, whose }) => {
      await i18n.changeLanguage(language);
      try {
        renderPage('/budget?scope=personal&owner=kid');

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

  it('gives a child only their own spending, with no shared scope and no settle card', async () => {
    household.myRole = 'Child';
    settlement = { isSettled: false, suggestions: [transfer('me', 'x')] };
    renderPage();
    await screen.findByText('12.34 PLN');
    expect(screen.queryByRole('radio', { name: 'Shared' })).not.toBeInTheDocument();
    expect(summaryParams[0]?.get('scope')).toBe('personal');
    expect(screen.queryByText(/You owe/)).not.toBeInTheDocument();
    expect(settlementCalls).toBe(0);
  });

  it('offers retry when the summary fails, not a zero total', async () => {
    summaryStatus = 500;
    renderPage();
    await screen.findByText(/The server could not load this data/);
    expect(screen.queryByText('0.00 PLN')).not.toBeInTheDocument();
    summaryStatus = 200;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('12.34 PLN');
  });

  it('says so when the settlement fails, as no debt line would read as settled', async () => {
    server.use(
      http.get(`${BASE}/api/budget/settlement`, () => new HttpResponse(null, { status: 500 })),
    );
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load this data/);
    expect(screen.getByText('12.34 PLN')).toBeInTheDocument();
  });

  it('prompts to settle up when I owe someone, and hides it when just mine', async () => {
    settlement = { isSettled: false, suggestions: [transfer('me', 'ania', 'Ania', '505.73')] };
    renderPage();
    const card = await screen.findByRole('link', { name: /You owe Ania 505\.73/ });
    expect(card).toHaveAttribute('href', '/budget/settlement');
    await userEvent.click(screen.getByRole('radio', { name: 'Just mine' }));
    await waitFor(() => {
      expect(screen.queryByText(/You owe/)).not.toBeInTheDocument();
    });
  });

  it('hides the settle card when everyone is settled', async () => {
    settlement = { isSettled: true, suggestions: [] };
    renderPage();
    await screen.findByText('12.34 PLN');
    await waitFor(() => {
      expect(settlementCalls).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/You owe|owes you/)).not.toBeInTheDocument();
  });

  it('lists the latest expenses of the month, description first, only from this scope', async () => {
    expenseItems = [
      expense({ id: 'e1', description: 'Weekly shop', amount: '20.00' }),
      expense({ id: 'e2', description: null, category: 'Transport', amount: '5.00' }),
      expense({ id: 'e3', accountId: 'foreign', description: 'Not in scope', amount: '9.00' }),
    ];
    renderPage();
    await screen.findByText('Weekly shop');
    expect(screen.getByRole('link', { name: /Weekly shop/ })).toHaveAttribute(
      'href',
      '/budget/expenses/e1',
    );
    expect(screen.getAllByText('Transport').length).toBeGreaterThan(0);
    expect(screen.queryByText('Not in scope')).not.toBeInTheDocument();
    expect(screen.getAllByText(/Ania paid · split with you/)).toHaveLength(2);
  });
});

describe('Limit dialog', () => {
  it('sets a first limit of zero without a revision', async () => {
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/budget/accounts/a1/limits/${currentMonth()}`, async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({
          accountId: 'a1',
          month: currentMonth(),
          amount: '0.00',
          revision: 1,
        });
      }),
    );
    renderPage();
    await showEmpty();
    await userEvent.click(await screen.findByRole('button', { name: 'Set limit for Everyday' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Limit (PLN)'), '0');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(put).toHaveBeenCalledWith({ amount: '0', expectedRevision: null });
    });
  });

  it('validates the amount, accepting a decimal comma', async () => {
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/budget/accounts/a1/limits/${currentMonth()}`, async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({
          accountId: 'a1',
          month: currentMonth(),
          amount: '12.50',
          revision: 1,
        });
      }),
    );
    renderPage();
    await showEmpty();
    await userEvent.click(await screen.findByRole('button', { name: 'Set limit for Everyday' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Limit (PLN)'), '12.3456');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(dialog).findByText('Enter an amount from 0 with at most two decimals.');
    expect(put).not.toHaveBeenCalled();
    await userEvent.clear(within(dialog).getByLabelText('Limit (PLN)'));
    await userEvent.type(within(dialog).getByLabelText('Limit (PLN)'), '12,50');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(put).toHaveBeenCalledWith({ amount: '12.50', expectedRevision: null });
    });
  });

  it.each([
    ['en', '1,234', 'Limit (PLN)', 'Save', /Not clear which amount this is/],
    ['en', '10000000000', 'Limit (PLN)', 'Save', /The amount is too large/],
    ['en', '100 EUR', 'Limit (PLN)', 'Save', /This amount is in another currency. Enter it in PLN/],
    ['pl', '100 EUR', /PLN/, 'Zapisz', /Ta kwota jest w innej walucie. Podaj ją w PLN/],
    ['pl', '1,234', /PLN/, 'Zapisz', /Nie wiadomo, o jaką kwotę chodzi/],
    ['pl', '10000000000', /PLN/, 'Zapisz', /Kwota jest za duża/],
  ])('says in %s what is wrong with %s', async (lang, text, label, save, message) => {
    await i18n.changeLanguage(lang);
    try {
      renderPage();
      await showEmpty();
      await userEvent.click(
        await screen.findByRole('button', { name: /(Set limit for|limit).*Everyday/i }),
      );
      const dialog = await screen.findByRole('dialog');
      await userEvent.type(within(dialog).getByLabelText(label), text);
      await userEvent.click(within(dialog).getByRole('button', { name: save }));
      expect(await within(dialog).findByText(message)).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('changes an existing limit with its revision and can clear it', async () => {
    envelopes = [envelope({ spent: '3.00', limit: '10.00', limitRevision: 4, remaining: '7.00' })];
    const put = vi.fn();
    const cleared = vi.fn();
    server.use(
      http.put(`${BASE}/api/budget/accounts/a1/limits/${currentMonth()}`, async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({
          accountId: 'a1',
          month: currentMonth(),
          amount: '20.00',
          revision: 5,
        });
      }),
      http.delete(`${BASE}/api/budget/accounts/a1/limits/${currentMonth()}`, ({ request }) => {
        cleared(new URL(request.url).searchParams.get('expectedRevision'));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Change limit for Everyday' }));
    let dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText('Limit (PLN)');
    expect(amount).toHaveValue('10.00');
    await userEvent.clear(amount);
    await userEvent.type(amount, '20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(put).toHaveBeenCalledWith({ amount: '20', expectedRevision: 4 });
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Change limit for Everyday' }));
    dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear limit' }));
    await waitFor(() => {
      expect(cleared).toHaveBeenCalledWith('4');
    });
  });

  it('keeps the typed limit on a conflict and saves it over the latest version', async () => {
    envelopes = [envelope({ limit: '10.00', limitRevision: 4, remaining: '10.00' })];
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/budget/accounts/a1/limits/${currentMonth()}`, async ({ request }) => {
        const body = (await request.json()) as { expectedRevision: number };
        put(body);
        return new HttpResponse(null, { status: body.expectedRevision === 5 ? 204 : 409 });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Change limit for Everyday' }));
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText('Limit (PLN)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '20');
    envelopes = [envelope({ limit: '15.00', limitRevision: 5, remaining: '15.00' })];
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(dialog).findByText(/It is .*15\.00.* now/);
    expect(amount).toHaveValue('20');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(put).toHaveBeenLastCalledWith({ amount: '20', expectedRevision: 5 });
  });
});

describe('Envelope order and empty envelopes', () => {
  const named = (name: string, spent: string, limit: string | null) =>
    envelope({ accountId: name, name, spent, limit, limitRevision: limit === null ? null : 1 });
  const section = () => screen.getByRole('region', { name: /Envelopes|Koperty/ });
  const shownNames = () =>
    within(section())
      .queryAllByRole('listitem')
      .map((li) => li.querySelector('p')?.textContent)
      .filter(Boolean);
  const toggle = (name: string | RegExp) => screen.findByRole('button', { name });
  const mixed = () => [
    named('Books', '0.00', null),
    named('Car', '3.00', null),
    named('Dining', '9.00', '10.00'),
    named('Fun', '0.00', '10.00'),
    named('Gifts', '0.00', null),
    named('Home', '12.00', '10.00'),
  ];

  it('puts the important envelopes first and hides the empty ones behind a button', async () => {
    envelopes = mixed();
    renderPage();
    const button = await toggle('Show 2 empty');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(shownNames()).toEqual(['Home', 'Dining', 'Car', 'Fun']);

    await userEvent.click(button);

    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAccessibleName('Hide 2 empty');
    expect(shownNames()).toEqual(['Home', 'Dining', 'Car', 'Fun', 'Books', 'Gifts']);
    // What follows the button in reading and tab order is what it has revealed.
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Set limit for Books' })).toHaveFocus();
  });

  it.each([
    [1, 'Pokaż 1 pustą kopertę', 'Ukryj 1 pustą kopertę'],
    [2, 'Pokaż 2 puste koperty', 'Ukryj 2 puste koperty'],
    [5, 'Pokaż 5 pustych kopert', 'Ukryj 5 pustych kopert'],
  ])('counts %i empty envelopes in Polish', async (count, show, hide) => {
    await i18n.changeLanguage('pl');
    try {
      envelopes = Array.from({ length: count }, (_, i) => named(`K${String(i)}`, '0.00', null));
      renderPage();
      const button = await toggle(show);
      await userEvent.click(button);
      expect(button).toHaveAccessibleName(hide);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('fills in a saved limit with a decimal comma in Polish', async () => {
    await i18n.changeLanguage('pl');
    try {
      envelopes = [envelope({ limit: '1234.50', limitRevision: 1, spent: '1.00' })];
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Zmień limit: Everyday' }));
      expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveValue('1234,50');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('says that nothing happened yet when every envelope is empty', async () => {
    envelopes = [named('Books', '0.00', null)];
    renderPage();
    await toggle('Show 1 empty');
    expect(screen.getByText('No spending or limits this month.')).toBeInTheDocument();
    expect(screen.queryByText('No envelopes here yet.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Envelopes with a limit/)).not.toBeInTheDocument();
    expect(screen.queryByText('0.00 left')).not.toBeInTheDocument();
  });

  it('shows no limit summary when no envelope has a limit', async () => {
    envelopes = [named('Car', '3.00', null)];
    renderPage();
    await screen.findByText('Car');
    expect(screen.queryByText(/Envelopes with a limit/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ left$/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /empty/ })).not.toBeInTheDocument();
  });

  it('keeps the limit summary for a limit of zero', async () => {
    envelopes = [named('Car', '0.00', '0.00')];
    renderPage();
    expect(await screen.findByText(/Envelopes with a limit/)).toBeInTheDocument();
  });

  it('has no button for empty envelopes under a limit filter', async () => {
    envelopes = mixed();
    renderPage('/budget?show=near');
    await screen.findByText('Dining');
    expect(shownNames()).toEqual(['Dining']);
    expect(screen.queryByRole('button', { name: /empty/ })).not.toBeInTheDocument();
  });

  it('places archived envelopes after the active ones, by their figures', async () => {
    envelopes = [
      named('Car', '3.00', null),
      { ...named('Old trip', '2.00', null), isArchived: true },
      { ...named('Zoo', '12.00', '10.00'), isArchived: true },
      named('Dining', '9.00', '10.00'),
      named('Toys', '1.00', null),
    ];
    renderPage();
    await screen.findByText('Car');
    expect(shownNames()).toEqual(['Dining', 'Car', 'Toys', 'ZooArchived', 'Old tripArchived']);
  });

  it('says in words that an envelope is near its limit or at it', async () => {
    envelopes = [
      named('Calm', '7.99', '10.00'),
      named('Close', '8.00', '10.00'),
      named('Full', '10.00', '10.00'),
      named('Untouched zero', '0.00', '0.00'),
    ];
    renderPage();
    const row = (name: string) =>
      within(section())
        .getAllByRole('listitem')
        .find((li) => within(li).queryByText(name));
    await screen.findByText('Close');
    expect(row('Calm')).toHaveTextContent('2.01 left');
    expect(row('Calm')).not.toHaveTextContent('Near');
    expect(row('Close')).toHaveTextContent('Near the limit, 2.00 left');
    expect(row('Full')).toHaveTextContent('At the limit');
    expect(row('Untouched zero')).toHaveTextContent('0.00 left');
  });

  it('shows no limit summary when only an archived envelope has a limit', async () => {
    envelopes = [{ ...named('Old trip', '0.00', '10.00'), isArchived: true }];
    renderPage();
    expect(await screen.findByText('0.00 of 10.00')).toBeInTheDocument();
    expect(
      screen.getByText('Archived, so this limit is not counted in the total.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Envelopes with a limit/)).not.toBeInTheDocument();
  });

  it('keeps the copy offer in a month where every envelope is empty', async () => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const month = new URL(request.url).searchParams.get('month');
        return HttpResponse.json({
          month,
          scope: 'Shared',
          currency: 'PLN',
          totalSpent: '0.00',
          envelopes: [named('Books', '0.00', month === currentMonth() ? null : '5.00')],
          categories: [],
        });
      }),
    );
    renderPage();
    expect(
      await screen.findByRole('button', { name: "Copy last month's limits" }),
    ).toBeInTheDocument();
    await toggle('Show 1 empty');
    expect(screen.queryByText(/Envelopes with a limit/)).not.toBeInTheDocument();
  });

  it('keeps the error for last month beside envelopes that are all empty', async () => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const month = new URL(request.url).searchParams.get('month');
        if (month !== currentMonth()) return new HttpResponse(null, { status: 500 });
        return HttpResponse.json({
          month,
          scope: 'Shared',
          currency: 'PLN',
          totalSpent: '0.00',
          envelopes: [named('Books', '0.00', null)],
          categories: [],
        });
      }),
    );
    renderPage();
    expect(
      await screen.findByRole('button', {
        name: `Retry: ${formatMonth(shiftMonth(currentMonth(), -1), 'en')}`,
      }),
    ).toBeInTheDocument();
    await toggle('Show 1 empty');
  });

  it("orders a managed member's envelopes the same way", async () => {
    envelopes = mixed();
    renderPage('/budget?scope=personal&owner=kid');
    await toggle('Show 2 empty');
    expect(shownNames()).toEqual(['Home', 'Dining', 'Car', 'Fun']);
  });

  it('keeps the order when a refetch returns the same envelopes in another order', async () => {
    envelopes = mixed();
    renderPage();
    await userEvent.click(await toggle('Show 2 empty'));
    const before = shownNames();

    // Car's new amount keeps it in its group and shows that the refetched list is on screen.
    envelopes = mixed()
      .toReversed()
      .map((e) => (e.name === 'Car' ? { ...e, spent: '4.00' } : e));
    await client.invalidateQueries();

    expect(await within(section()).findByText('4.00')).toBeInTheDocument();
    expect(shownNames()).toEqual(before);
  });

  const saveLimit = (limit: string | null, others: Record<string, unknown>[] = []) => {
    const after = () => {
      envelopes = [named('Books', '0.00', limit), named('Car', '3.00', null), ...others];
    };
    server.use(
      http.put(`${BASE}/api/budget/accounts/Books/limits/${currentMonth()}`, () => {
        after();
        return HttpResponse.json({});
      }),
      http.delete(`${BASE}/api/budget/accounts/Books/limits/${currentMonth()}`, () => {
        after();
        return new HttpResponse(null, { status: 204 });
      }),
    );
  };

  it('keeps focus on an envelope that moves up because it got a limit', async () => {
    envelopes = [named('Books', '0.00', null), named('Car', '3.00', null)];
    saveLimit('10.00');
    renderPage();
    await userEvent.click(await toggle('Show 1 empty'));
    await userEvent.click(screen.getByRole('button', { name: 'Set limit for Books' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Limit (PLN)'), '10');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Change limit for Books' })).toHaveFocus();
    });
    expect(screen.queryByRole('button', { name: /empty/ })).not.toBeInTheDocument();
  });

  it('keeps focus on an envelope that clearing its limit moves among the shown empty ones', async () => {
    envelopes = [
      named('Books', '0.00', '10.00'),
      named('Car', '3.00', null),
      named('Gifts', '0.00', null),
    ];
    saveLimit(null, [named('Gifts', '0.00', null)]);
    renderPage();
    await userEvent.click(await toggle('Show 1 empty'));
    await userEvent.click(screen.getByRole('button', { name: 'Change limit for Books' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear limit' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Set limit for Books' })).toHaveFocus();
    });
    expect(screen.getByRole('button', { name: 'Hide 2 empty' })).toBeInTheDocument();
  });

  it('moves focus to the button when clearing a limit hides the envelope', async () => {
    envelopes = [named('Books', '0.00', '10.00'), named('Car', '3.00', null)];
    saveLimit(null);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Change limit for Books' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear limit' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Show 1 empty' })).toHaveFocus();
    });
  });

  it('moves focus to the button for a hidden envelope also when the click did not focus its row', async () => {
    envelopes = [named('Books', '0.00', '10.00'), named('Car', '3.00', null)];
    saveLimit(null);
    renderPage();
    clickAsSafari(await screen.findByRole('button', { name: 'Change limit for Books' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear limit' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Show 1 empty' })).toHaveFocus();
    });
  });

  it('returns focus to the envelope on cancel also when the click did not focus its row', async () => {
    envelopes = [named('Books', '0.00', '10.00'), named('Car', '3.00', null)];
    renderPage();
    clickAsSafari(await screen.findByRole('button', { name: 'Change limit for Books' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Change limit for Books' })).toHaveFocus();
    });
  });
});
