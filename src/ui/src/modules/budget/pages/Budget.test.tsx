import { ToastProvider } from '@shared/context/ToastContext';
import { formatMonth } from '@shared/lib/format';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { lazy } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';
import { currentMonth, shiftMonth } from '../lib/dates';

import BudgetPage from './BudgetPage';
import EnvelopesPage from './EnvelopesPage';

import type { FakeHouseholdState } from '@/test/utils/householdState';

import { SuspenseWrapper } from '@/app/SuspenseWrapper';
import { server } from '@/test/mocks/server';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

const household: FakeHouseholdState = {
  household: { id: 'h1' },
  myRole: 'Owner',
  myPersonId: 'me',
  members: [
    { personId: 'me', displayName: 'Alex', role: 'Owner', isManaged: false },
    { personId: 'kid', displayName: 'Sam', role: 'Child', isManaged: true },
    { personId: 'bea', displayName: 'Bea', role: 'Adult', isManaged: false },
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
const shared = {
  id: 'a1',
  name: 'Everyday',
  visibility: 'Household',
  ownerPersonId: null,
  isArchived: false,
  revision: 1,
  createdAt: '2026-10-02T10:00:00Z',
};
const personal = { ...shared, id: 'a2', name: 'Mine', visibility: 'Personal', ownerPersonId: 'me' };
const holidays = { ...shared, id: 'a4', name: 'Holidays' };
const archived = { ...shared, id: 'a3', name: 'Old trip', isArchived: true, revision: 3 };

const envelopeSummary = (
  account: Pick<typeof shared, 'id' | 'name' | 'visibility' | 'isArchived'> & {
    ownerPersonId: string | null;
  },
  count: number,
  limit: string | null,
) => ({
  accountId: account.id,
  name: account.name,
  visibility: account.visibility,
  ownerPersonId: account.ownerPersonId,
  isArchived: account.isArchived,
  spent: '10.00',
  expenseCount: count,
  limit,
  limitRevision: limit === null ? null : 2,
  remaining: null,
  isOverspent: false,
});
let summaries: Record<string, unknown[]>;
let summaryParams: URLSearchParams[];

let client: QueryClient;
let budget: { id: string; currency: string } | null;
let accounts: (Omit<typeof shared, 'ownerPersonId'> & { ownerPersonId: string | null })[];

function ui(path: string) {
  return (
    <HouseholdStateContext value={{ ...household }}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/budget" element={<BudgetLayout />}>
              <Route index element={<BudgetPage />} />
              <Route path="envelopes" element={<EnvelopesPage />} />
              <Route path="settlement" element={null} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </HouseholdStateContext>
  );
}

function renderAt(path = '/budget') {
  const Wrapper = createWrapper(client);
  const view = render(<Wrapper>{ui(path)}</Wrapper>);
  return {
    ...view,
    rerenderAt: (next: string) => {
      view.rerender(<Wrapper>{ui(next)}</Wrapper>);
    },
  };
}

beforeEach(() => {
  initI18n([budgetModule]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  household.household = { id: 'h1' };
  household.myRole = 'Owner';
  budget = { id: 'b1', currency: 'PLN' };
  accounts = [shared, holidays, personal, archived];
  summaries = {
    shared: [envelopeSummary(shared, 3, '3000.00'), envelopeSummary(holidays, 0, null)],
    personal: [envelopeSummary(personal, 1, '0.00')],
  };
  summaryParams = [];
  server.use(
    http.get(`${BASE}/api/budget`, () =>
      budget ? HttpResponse.json(budget) : new HttpResponse(null, { status: 404 }),
    ),
    http.get(`${BASE}/api/budget/summary`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      summaryParams.push(params);
      return HttpResponse.json({
        month: params.get('month'),
        scope: params.get('scope'),
        currency: 'PLN',
        totalSpent: '0.00',
        expenseCount: 0,
        envelopes: summaries[params.get('scope') ?? 'shared'] ?? [],
        categories: [],
      });
    }),
    http.get(`${BASE}/api/budget/expenses`, () =>
      HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 5 }),
    ),
    http.get(`${BASE}/api/budget/accounts`, () =>
      HttpResponse.json({ items: accounts, totalCount: accounts.length, page: 1, pageSize: 100 }),
    ),
    http.get(`${BASE}/api/budget/settlement`, () =>
      HttpResponse.json({ currency: 'PLN', isSettled: true, balances: [], suggestions: [] }),
    ),
  );
});

describe('Budget gate', () => {
  it('lets an adult choose a currency and set up Budget', async () => {
    budget = null;
    const initialize = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget`, async ({ request }) => {
        initialize(await request.json());
        budget = { id: 'b1', currency: 'EUR' };
        return HttpResponse.json(budget, { status: 201 });
      }),
    );
    renderAt();
    await screen.findByRole('heading', { name: 'Set up Budget' });
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Set up Budget' }));
    await screen.findByRole('heading', { name: 'Envelopes' });
    expect(initialize).toHaveBeenCalledWith({ currency: 'EUR' });
  });

  it('tells a child to ask an adult when Budget is not set up', async () => {
    household.myRole = 'Child';
    budget = null;
    renderAt();
    await screen.findByRole('heading', { name: 'Ask an adult to set up Budget' });
    expect(screen.queryByRole('button', { name: 'Set up Budget' })).not.toBeInTheDocument();
  });

  it('shows a guest the unavailable state without asking the server for data', async () => {
    household.myRole = 'Guest';
    const requested = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget`, () => {
        requested();
        return HttpResponse.json(budget);
      }),
    );
    renderAt();
    await screen.findByRole('heading', { name: 'Budget is not available' });
    expect(requested).not.toHaveBeenCalled();
  });

  it('shows the unavailable state when the server says forbidden', async () => {
    server.use(http.get(`${BASE}/api/budget`, () => new HttpResponse(null, { status: 403 })));
    renderAt();
    await screen.findByRole('heading', { name: 'Budget is not available' });
    expect(screen.queryByText('Everyday')).not.toBeInTheDocument();
  });

  it('offers retry when the lookup fails, not an empty or setup state', async () => {
    server.use(http.get(`${BASE}/api/budget`, () => new HttpResponse(null, { status: 500 })));
    renderAt();
    await screen.findByText(/The server could not load this data/);
    expect(screen.queryByRole('heading', { name: 'Set up Budget' })).not.toBeInTheDocument();

    server.use(http.get(`${BASE}/api/budget`, () => HttpResponse.json(budget)));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('heading', { name: 'Envelopes' });
  });

  it('moves the focus to the heading of a page whose code loads only after Retry', async () => {
    const code = Promise.withResolvers<{ default: () => React.JSX.Element }>();
    const LazyPage = lazy(() => code.promise);
    const Wrapper = createWrapper(client);
    server.use(http.get(`${BASE}/api/budget`, () => new HttpResponse(null, { status: 500 })));
    render(
      <Wrapper>
        <HouseholdStateContext value={{ ...household }}>
          <MemoryRouter initialEntries={['/budget']}>
            <SuspenseWrapper>
              <Routes>
                <Route path="/budget" element={<BudgetLayout />}>
                  <Route index element={<LazyPage />} />
                </Route>
              </Routes>
            </SuspenseWrapper>
          </MemoryRouter>
        </HouseholdStateContext>
      </Wrapper>,
    );
    (await screen.findByRole('button', { name: 'Retry' })).focus();
    server.use(http.get(`${BASE}/api/budget`, () => HttpResponse.json(budget)));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => {
      expect(document.body).toHaveFocus();
    });

    code.resolve({ default: () => <h1>Lazy page</h1> });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Lazy page' })).toHaveFocus();
    });
  });

  it('keeps the title and the month switch while the lookup fails', async () => {
    server.use(http.get(`${BASE}/api/budget`, () => HttpResponse.error()));
    renderAt();
    expect(await screen.findByRole('alert')).toHaveTextContent(/Check your connection/);
    expect(screen.getByRole('heading', { level: 1, name: 'Overview' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));

    server.use(http.get(`${BASE}/api/budget`, () => HttpResponse.json(budget)));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('heading', { name: 'Envelopes' });
    // The month chosen beside the error is the one that opens.
    expect(summaryParams[0]?.get('month')).toBe(shiftMonth(currentMonth(), -1));
  });

  it.each([
    ['envelopes', 'Envelopes'],
    ['settlement', 'Settle up'],
  ])('titles /budget/%s as %s, without a month switch', async (path, title) => {
    server.use(http.get(`${BASE}/api/budget`, () => new HttpResponse(null, { status: 500 })));
    renderAt(`/budget/${path}`);
    await screen.findByRole('alert');
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument();
  });

  it('drops cached Budget data when the household changes', async () => {
    const view = renderAt();
    await screen.findByRole('heading', { name: 'Envelopes' });
    expect(client.getQueryCache().findAll({ queryKey: ['budget'] }).length).toBeGreaterThan(0);

    household.household = { id: 'h2' };
    view.rerenderAt('/budget');

    await waitFor(() => {
      const keys = client
        .getQueryCache()
        .findAll({ queryKey: ['budget'] })
        .map((q) => q.queryKey[3]);
      expect(keys).not.toContain('h1');
    });
  });
});

describe("Copying last month's limits", () => {
  const month = currentMonth();
  const previous = shiftMonth(month, -1);
  let limits: Record<string, unknown[]>;
  let copies: { month: unknown; body: unknown }[];

  const summaryFor = (envelopes: unknown[], params: URLSearchParams) =>
    HttpResponse.json({
      month: params.get('month'),
      scope: params.get('scope'),
      currency: 'PLN',
      totalSpent: '0.00',
      expenseCount: 0,
      envelopes,
      categories: [],
    });

  beforeEach(() => {
    limits = {
      [month]: [envelopeSummary(shared, 0, null)],
      [previous]: [envelopeSummary(shared, 0, '0.00')],
    };
    copies = [];
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const params = new URL(request.url).searchParams;
        return summaryFor(limits[params.get('month') ?? ''] ?? [], params);
      }),
      http.post(`${BASE}/api/budget/limits/:month/copy-previous`, async ({ request, params }) => {
        copies.push({ month: params.month, body: await request.json() });
        limits[month] = [envelopeSummary(shared, 0, '0.00')];
        return HttpResponse.json([{ accountId: 'a1', month, amount: '0.00', revision: 1 }]);
      }),
    );
  });

  const button = () => screen.findByRole('button', { name: "Copy last month's limits" });
  const noButton = async () => {
    await screen.findByRole('heading', { name: 'Envelopes' });
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(screen.queryByRole('button', { name: /last month/ })).not.toBeInTheDocument();
  };

  it('copies the shown scope in one click and then withdraws the offer', async () => {
    renderAt();

    await userEvent.click(await button());

    expect(await screen.findByText('Copied 1 limit.')).toBeInTheDocument();
    await noButton();
    expect(copies).toEqual([{ month, body: { scope: 'shared', ownerPersonId: null } }]);
  });

  it("copies a managed member's limits when their spending is shown", async () => {
    renderAt('/budget?scope=personal&owner=kid');

    await userEvent.click(await button());

    await waitFor(() => {
      expect(copies).toEqual([{ month, body: { scope: 'personal', ownerPersonId: 'kid' } }]);
    });
  });

  it('is still offered when only some envelopes have a limit, and says that those stay', async () => {
    limits[month] = [envelopeSummary(shared, 0, null), envelopeSummary(holidays, 0, '5.00')];
    limits[previous] = [envelopeSummary(shared, 0, '10.00'), envelopeSummary(holidays, 0, '7.00')];
    renderAt();

    expect(await button()).toBeEnabled();
    expect(screen.getByText(/limits already set stay as they are/)).toBeInTheDocument();
  });

  it('is offered for an envelope that the filter hides', async () => {
    limits[month] = [envelopeSummary(shared, 0, '0.00'), envelopeSummary(holidays, 0, null)];
    limits[previous] = [envelopeSummary(shared, 0, '0.00'), envelopeSummary(holidays, 0, '7.00')];
    renderAt('/budget?show=over');

    expect(await button()).toBeEnabled();
  });

  it('is not offered when every envelope that had a limit has one, even behind a filter', async () => {
    limits[month] = [envelopeSummary(shared, 0, '0.00'), envelopeSummary(holidays, 0, null)];
    renderAt('/budget?show=over');

    await noButton();
  });

  it.each([
    ['had no limit', envelopeSummary(shared, 0, null)],
    ['had a limit only on an archived envelope', envelopeSummary(archived, 0, '5.00')],
  ])('is not offered when the previous month %s', async (_, envelope) => {
    limits[previous] = [envelope];
    renderAt();

    await noButton();
  });

  it('says when the copy failed and keeps the button', async () => {
    server.use(
      http.post(
        `${BASE}/api/budget/limits/:month/copy-previous`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderAt();

    await userEvent.click(await button());

    expect(await screen.findByText('Could not copy the limits. Try again.')).toBeInTheDocument();
    expect(await button()).toBeEnabled();
  });

  it('neither offers a copy nor reports an error in the first month the API accepts', async () => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const params = new URL(request.url).searchParams;
        if ((params.get('month') ?? '') < '2000-01') return new HttpResponse(null, { status: 400 });
        return summaryFor([envelopeSummary(shared, 0, null)], params);
      }),
    );
    renderAt('/budget?month=2000-01');

    await noButton();
    expect(screen.queryByRole('button', { name: 'Retry: December 1999' })).not.toBeInTheDocument();
  });

  it('says when the month before did not load, and offers the copy after a retry', async () => {
    let failing = true;
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const params = new URL(request.url).searchParams;
        if (failing && params.get('month') === previous)
          return new HttpResponse(null, { status: 500 });
        return summaryFor(limits[params.get('month') ?? ''] ?? [], params);
      }),
    );
    renderAt();
    const retry = await screen.findByRole('button', {
      name: `Retry: ${formatMonth(previous, 'en')}`,
    });
    expect(screen.queryByRole('button', { name: /last month/ })).not.toBeInTheDocument();

    failing = false;
    await userEvent.click(retry);

    expect(await button()).toBeEnabled();
  });

  describe('hiding the offer', () => {
    const hide = () => screen.findByRole('button', { name: 'Hide this offer' });
    const reload = (path?: string) => {
      cleanup();
      client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderAt(path);
    };

    beforeEach(() => {
      window.localStorage.clear();
    });
    afterEach(() => {
      vi.restoreAllMocks();
      household.myPersonId = 'me';
      window.localStorage.clear();
    });

    it('hides it with the mouse, copies nothing and stays hidden after a reload', async () => {
      renderAt();

      await userEvent.click(await hide());

      await noButton();
      expect(screen.queryByText(/Copying fills in/)).not.toBeInTheDocument();
      reload();
      await noButton();
      expect(copies).toEqual([]);
    });

    it('hides it with the keyboard and moves focus to the envelopes heading', async () => {
      renderAt();
      (await button()).focus();

      await userEvent.tab();
      expect(await hide()).toHaveFocus();
      await userEvent.keyboard('{Enter}');

      await noButton();
      expect(screen.getByRole('heading', { name: 'Envelopes' })).toHaveFocus();
    });

    it('still offers the copy in another month', async () => {
      const next = shiftMonth(month, 1);
      limits[month] = [envelopeSummary(shared, 0, null), envelopeSummary(holidays, 0, '7.00')];
      limits[next] = [envelopeSummary(shared, 0, null), envelopeSummary(holidays, 0, null)];
      renderAt();

      await userEvent.click(await hide());
      await noButton();

      reload(`/budget?month=${next}`);
      expect(await button()).toBeEnabled();
    });

    it.each([
      ['shared', '/budget', ['/budget?scope=personal', '/budget?scope=personal&owner=kid']],
      ['own', '/budget?scope=personal', ['/budget', '/budget?scope=personal&owner=kid']],
      [
        "a managed member's",
        '/budget?scope=personal&owner=kid',
        ['/budget', '/budget?scope=personal'],
      ],
    ])('hidden in the %s view, it is still offered in the others', async (_, hidden, others) => {
      renderAt(hidden);
      await userEvent.click(await hide());
      await noButton();

      for (const path of others) {
        reload(path);
        expect(await button()).toBeEnabled();
      }
      reload(hidden);
      await noButton();
    });

    it('is still offered to another person on the same device', async () => {
      renderAt();
      await userEvent.click(await hide());
      await noButton();

      household.myPersonId = 'bea';
      reload();

      expect(await button()).toBeEnabled();
    });

    it('is still offered in another household that the person joins', async () => {
      renderAt();
      await userEvent.click(await hide());
      await noButton();

      household.household = { id: 'h2' };
      reload();

      expect(await button()).toBeEnabled();
    });

    it('stays hidden only in its own view when switching without a reload', async () => {
      renderAt();
      // "Mine" is loaded first, so that switching back and forth comes from the cache.
      await userEvent.click(await screen.findByRole('radio', { name: /mine/i }));
      await button();
      await userEvent.click(screen.getByRole('radio', { name: /shared/i }));
      await userEvent.click(await hide());
      await noButton();

      await userEvent.click(screen.getByRole('radio', { name: /mine/i }));
      expect(await button()).toBeEnabled();
      await userEvent.click(screen.getByRole('radio', { name: /shared/i }));
      await noButton();
    });

    it('cannot be hidden while a copy is running, so that a failure is seen', async () => {
      const answer = Promise.withResolvers<undefined>();
      server.use(
        http.post(`${BASE}/api/budget/limits/:month/copy-previous`, async () => {
          await answer.promise;
          return new HttpResponse(null, { status: 500 });
        }),
      );
      renderAt();

      await userEvent.click(await button());
      await waitFor(async () => {
        expect(await hide()).toBeDisabled();
      });
      answer.resolve(undefined);

      expect(await screen.findByText('Could not copy the limits. Try again.')).toBeInTheDocument();
      expect(await hide()).toBeEnabled();
    });

    it('hides it for now when the browser blocks storage', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      renderAt();

      await userEvent.click(await hide());

      await noButton();
    });
  });

  it('offers the copy in Polish', async () => {
    await i18next.changeLanguage('pl');
    try {
      renderAt();

      await userEvent.click(
        await screen.findByRole('button', { name: 'Skopiuj limity z poprzedniego miesiąca' }),
      );

      expect(await screen.findByText('Skopiowano 1 limit.')).toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('en');
    }
  });
});

describe('Envelopes', () => {
  const openMenu = async (name: string, item: string) => {
    await userEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
    await userEvent.click(await screen.findByRole('menuitem', { name: item }));
  };

  it('groups envelopes into Shared and Personal sections with a count each', async () => {
    renderAt('/budget/envelopes');
    await screen.findByRole('heading', { level: 1, name: 'Envelopes' });
    await screen.findByRole('heading', { name: 'Shared · 2' });
    expect(screen.getByRole('heading', { name: 'Personal · 1' })).toBeInTheDocument();
    expect(screen.getByText('Owners and adults can see these')).toBeInTheDocument();
    expect(screen.getByText('Only you can see these')).toBeInTheDocument();
  });

  it("shows this month's expense count and limit from the server summary", async () => {
    renderAt('/budget/envelopes');
    await screen.findByText('Everyday');
    expect(await screen.findByText(/3 expenses in /)).toBeInTheDocument();
    expect(screen.getByText(/3.?000\.00 \/ month/)).toBeInTheDocument();
    // The request is for the current month and each scope, never a client-side recount.
    const scopes = summaryParams
      .map((p) => `${p.get('scope') ?? ''} ${p.get('month') ?? ''}`)
      .sort();
    expect(scopes).toEqual([`personal ${currentMonth()}`, `shared ${currentMonth()}`]);
  });

  it('tells a zero limit from no limit', async () => {
    renderAt('/budget/envelopes');
    await screen.findByText(/· 0\.00 \/ month/);
    expect(screen.getByText(/1 expense in /)).toBeInTheDocument();
    expect(screen.getAllByText(/No limit/)).toHaveLength(1);
  });

  it('keeps archived envelopes in a collapsed section where they can be restored', async () => {
    renderAt('/budget/envelopes');
    const summary = await screen.findByText('Archived · 1');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('Old trip')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Old trip' })).toBeInTheDocument();
  });

  it('sets a limit from the menu', async () => {
    renderAt('/budget/envelopes');
    await openMenu('Holidays', 'Set limit');
    await screen.findByRole('heading', {
      name: `Limit for Holidays · ${formatMonth(currentMonth(), 'en')}`,
    });
  });

  it('shows personal envelopes of managed members with their owner, and a softer privacy note', async () => {
    accounts = [shared, { ...personal, id: 'a5', name: 'Sam allowance', ownerPersonId: 'kid' }];
    summaries = { shared: [], personal: [] };
    renderAt('/budget/envelopes');
    await screen.findByText('Sam allowance');
    expect(screen.getByText(/Personal · Sam/)).toBeInTheDocument();
    expect(screen.queryByText('Only you can see these')).not.toBeInTheDocument();
  });

  describe('with envelopes of two managed members', () => {
    const allowance = { ...personal, id: 'a5', name: 'Sam allowance', ownerPersonId: 'kid' };
    const gear = { ...allowance, id: 'a6', name: 'Sam gear' };
    const toys = { ...allowance, id: 'a7', name: 'Tom toys', ownerPersonId: 'tom' };
    const { members } = household;
    let figures: Record<string, () => Response>;
    let asked: string[];

    const summaryOf = (envelopes: unknown[]) =>
      HttpResponse.json({
        month: currentMonth(),
        scope: 'Personal',
        currency: 'PLN',
        totalSpent: '10.00',
        expenseCount: 4,
        envelopes,
        categories: [],
      });

    beforeEach(() => {
      household.members = [
        ...members,
        { personId: 'tom', displayName: 'Tom', role: 'Child', isManaged: true },
      ];
      accounts = [shared, personal, toys, allowance, gear];
      asked = [];
      figures = {
        kid: () =>
          summaryOf([envelopeSummary(allowance, 4, '50.00'), envelopeSummary(gear, 2, null)]),
        tom: () => summaryOf([envelopeSummary(toys, 7, null)]),
      };
      server.use(
        http.get(`${BASE}/api/budget/summary`, ({ request }) => {
          const owner = new URL(request.url).searchParams.get('ownerPersonId');
          if (owner === null) return undefined;
          asked.push(owner);
          return figures[owner]?.();
        }),
      );
    });
    afterEach(() => {
      household.members = members;
    });

    const row = async (name: string) => {
      const item = (await screen.findByText(name)).closest('li');
      if (!item) throw new Error('no row');
      return within(item);
    };

    it('shows each count and limit, asking once for each member', async () => {
      renderAt('/budget/envelopes');

      const sam = await row('Sam allowance');
      expect(await sam.findByText(/4 expenses in .* · .*50\.00/)).toBeInTheDocument();
      expect(await (await row('Sam gear')).findByText(/2 expenses in /)).toBeInTheDocument();
      expect(await (await row('Tom toys')).findByText(/7 expenses in /)).toBeInTheDocument();
      expect(asked.sort()).toEqual(['kid', 'tom']);
    });

    it('changes the limit and shows the new one', async () => {
      const put = vi.fn();
      server.use(
        http.put(`${BASE}/api/budget/accounts/a5/limits/${currentMonth()}`, async ({ request }) => {
          put(await request.json());
          figures.kid = () => summaryOf([envelopeSummary(allowance, 4, '80.00')]);
          return HttpResponse.json({});
        }),
      );
      renderAt('/budget/envelopes');
      const sam = await row('Sam allowance');
      await sam.findByText(/50\.00/);
      await openMenu('Sam allowance', 'Change limit');
      const amount = await screen.findByLabelText('Limit (PLN)');
      await userEvent.clear(amount);
      await userEvent.type(amount, '80');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      expect(await sam.findByText(/80\.00/)).toBeInTheDocument();
      expect(put).toHaveBeenCalledWith({ amount: '80', expectedRevision: 2 });
    });

    it('says once whose figures did not load, keeps the other rows and tries again', async () => {
      const works = figures.kid;
      figures.kid = () => new HttpResponse(null, { status: 500 });
      renderAt('/budget/envelopes');

      expect(await screen.findByText('Envelopes: Sam')).toBeInTheDocument();
      expect(screen.queryByText('Envelopes: Tom')).not.toBeInTheDocument();
      expect(await screen.findByText(/3 expenses in /)).toBeInTheDocument();
      expect(await (await row('Tom toys')).findByText(/7 expenses in /)).toBeInTheDocument();
      const sam = await row('Sam allowance');
      expect(sam.queryByText(/expenses in /)).not.toBeInTheDocument();

      if (works) figures.kid = works;
      await userEvent.click(screen.getByRole('button', { name: /Envelopes: Sam/ }));
      expect(await sam.findByText(/4 expenses in /)).toBeInTheDocument();
      expect(screen.queryByText('Envelopes: Sam')).not.toBeInTheDocument();
    });
  });

  it('creates a shared envelope and explains who can see it', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/accounts`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ ...shared, id: 'new', name: 'Holidays' }, { status: 201 });
      }),
    );
    renderAt('/budget/envelopes');
    await userEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    expect(
      screen.getByText(/Shared envelopes are visible to the household's owners/),
    ).toBeVisible();
    await userEvent.type(screen.getByLabelText('Name'), 'Holidays');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        name: 'Holidays',
        visibility: 'Household',
        ownerPersonId: null,
      });
    });
  });

  it('lets an adult open a personal envelope for themselves or a managed member only', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/budget/accounts`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ ...personal, id: 'new' }, { status: 201 });
      }),
    );
    renderAt('/budget/envelopes');
    await userEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    await userEvent.selectOptions(screen.getByLabelText('Who can see it'), 'Personal');
    expect(screen.getByText(/private to its owner/)).toBeVisible();
    const owner = screen.getByLabelText('Whose envelope');
    expect([...owner.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['You', 'Sam']);
    await userEvent.selectOptions(owner, 'kid');
    await userEvent.type(screen.getByLabelText('Name'), 'Sam allowance');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        name: 'Sam allowance',
        visibility: 'Personal',
        ownerPersonId: 'kid',
      });
    });
  });

  it('gives a child only their own personal envelope', async () => {
    household.myRole = 'Child';
    accounts = [personal];
    renderAt('/budget/envelopes');
    await userEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    expect(screen.queryByLabelText('Who can see it')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Whose envelope')).not.toBeInTheDocument();
    expect(screen.getByText(/private to its owner/)).toBeVisible();
  });

  it('validates the name before sending', async () => {
    renderAt('/budget/envelopes');
    await userEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Enter a name.');
  });

  it('says at the name when another envelope already has it', async () => {
    server.use(
      http.post(`${BASE}/api/budget/accounts`, () =>
        HttpResponse.json({ code: 'budget.duplicate_envelope_name' }, { status: 422 }),
      ),
    );
    renderAt('/budget/envelopes');
    await userEvent.click(await screen.findByRole('button', { name: 'New envelope' }));
    await userEvent.type(screen.getByLabelText('Name'), 'everyday');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/Another envelope already has this name/)).toBeVisible();
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(screen.getByLabelText('Name')).toHaveValue('everyday');
  });

  it('renames with the expected revision', async () => {
    const rename = vi.fn();
    server.use(
      http.put(`${BASE}/api/budget/accounts/a1`, async ({ request }) => {
        rename(await request.json());
        return HttpResponse.json({ ...shared, name: 'Daily', revision: 2 });
      }),
    );
    renderAt('/budget/envelopes');
    await openMenu('Everyday', 'Rename');
    const name = screen.getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Daily');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(rename).toHaveBeenCalledWith({ name: 'Daily', expectedRevision: 1 });
    });
  });

  it('keeps the typed name on a conflict and saves it over the latest version', async () => {
    let stored: Record<string, unknown> = shared;
    const rename = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () =>
        HttpResponse.json({ items: [stored], totalCount: 1, page: 1, pageSize: 100 }),
      ),
      http.put(`${BASE}/api/budget/accounts/a1`, async ({ request }) => {
        const body = (await request.json()) as { expectedRevision: number };
        rename(body);
        return body.expectedRevision === 2
          ? HttpResponse.json({ ...stored, revision: 3 })
          : new HttpResponse(null, { status: 409 });
      }),
    );
    renderAt('/budget/envelopes');
    await openMenu('Everyday', 'Rename');
    const name = screen.getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Daily');
    stored = { ...shared, name: 'Theirs', revision: 2 };
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(/It is called “Theirs” now/);
    expect(name).toHaveValue('Daily');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(rename).toHaveBeenLastCalledWith({ name: 'Daily', expectedRevision: 2 });
  });

  it('archives and restores with the expected revision', async () => {
    const calls: string[] = [];
    server.use(
      http.post(`${BASE}/api/budget/accounts/a1/archive`, async ({ request }) => {
        calls.push(`archive ${JSON.stringify(await request.json())}`);
        return HttpResponse.json({ ...shared, isArchived: true, revision: 2 });
      }),
      http.post(`${BASE}/api/budget/accounts/a3/restore`, async ({ request }) => {
        calls.push(`restore ${JSON.stringify(await request.json())}`);
        return HttpResponse.json({ ...archived, isArchived: false, revision: 4 });
      }),
    );
    renderAt('/budget/envelopes');
    await openMenu('Everyday', 'Archive');
    await userEvent.click(await screen.findByRole('button', { name: 'Restore Old trip' }));
    await waitFor(() => {
      expect(calls).toEqual(['archive {"expectedRevision":1}', 'restore {"expectedRevision":3}']);
    });
  });

  it('explains a revision conflict and refreshes the list', async () => {
    const loads = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () => {
        loads();
        return HttpResponse.json({ items: accounts, totalCount: 3, page: 1, pageSize: 100 });
      }),
      http.post(
        `${BASE}/api/budget/accounts/a1/archive`,
        () => new HttpResponse(null, { status: 409 }),
      ),
    );
    renderAt('/budget/envelopes');
    await openMenu('Everyday', 'Archive');
    await screen.findByText(/Someone else changed this envelope/);
    await waitFor(() => {
      expect(loads.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it('shows a retryable error when the list fails to load', async () => {
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () => new HttpResponse(null, { status: 500 })),
    );
    renderAt('/budget/envelopes');
    await screen.findByText(/The server could not load this data/);
    expect(screen.queryByText('No envelopes yet')).not.toBeInTheDocument();
  });

  it('distinguishes a genuinely empty list', async () => {
    accounts = [];
    renderAt('/budget/envelopes');
    await screen.findByText('No envelopes yet');
  });
});

describe('Overview month figures', () => {
  const totals = (current: string, previous: string) => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const month = new URL(request.url).searchParams.get('month');
        return HttpResponse.json({
          month,
          scope: 'shared',
          currency: 'PLN',
          totalSpent: month === currentMonth() ? current : previous,
          expenseCount: 1,
          envelopes: [envelopeSummary(shared, 1, '3000.00')],
          categories: [],
        });
      }),
    );
  };

  it('marks a rise in the over tone and a drop in the good tone', async () => {
    totals('108.00', '100.00');
    const view = renderAt();
    expect(await screen.findByText('+8%')).toHaveClass('text-over');
    expect(screen.getByText(/^vs\. /)).toBeInTheDocument();

    view.unmount();
    client.clear();
    totals('92.00', '100.00');
    renderAt();
    expect(await screen.findByText('−8%')).toHaveClass('text-good');
  });

  it('compares with the previous month of the same scope and person', async () => {
    // [this month, month before] per whose spending is shown.
    const byWho: Record<string, [string, string]> = {
      shared: ['108.00', '100.00'],
      personal: ['50.00', '200.00'],
      kid: ['130.00', '65.00'],
    };
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const params = new URL(request.url).searchParams;
        const who = params.get('ownerPersonId') ?? params.get('scope') ?? '';
        const [current, before] = byWho[who] ?? ['0.00', '0.00'];
        return HttpResponse.json({
          month: params.get('month'),
          scope: params.get('scope'),
          currency: 'PLN',
          totalSpent: params.get('month') === currentMonth() ? current : before,
          expenseCount: 1,
          envelopes: [],
          categories: [],
        });
      }),
    );
    renderAt();
    await screen.findByText('+8%');
    await userEvent.click(screen.getByRole('radio', { name: 'Just mine' }));
    expect(await screen.findByText('−75%')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Whose spending'), 'kid');
    expect(await screen.findByText('+100%')).toBeInTheDocument();
  });

  it('shows no change for a month that has not started', async () => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const month = new URL(request.url).searchParams.get('month') ?? '';
        return HttpResponse.json({
          month,
          scope: 'shared',
          currency: 'PLN',
          totalSpent: month > currentMonth() ? '0.00' : '108.00',
          expenseCount: 1,
          envelopes: [],
          categories: [],
        });
      }),
    );
    renderAt();
    await screen.findByText('0%');
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await screen.findByText('0.00 PLN');
    expect(screen.queryByText(/^vs\. /)).not.toBeInTheDocument();
  });

  it('hides the change when the previous month had no spending', async () => {
    totals('108.00', '0.00');
    renderAt();
    await screen.findByText(/days? left/);
    expect(screen.queryByText(/^vs\. /)).not.toBeInTheDocument();
  });

  it('hides days left for a past month', async () => {
    totals('108.00', '100.00');
    renderAt();
    await screen.findByText(/days? left/);
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await screen.findByText(/^vs\. /);
    expect(screen.queryByText(/days? left/)).not.toBeInTheDocument();
  });
});

describe('Envelope filters', () => {
  it('narrows the list and says when a filter matches nothing', async () => {
    summaries = {
      shared: [
        { ...envelopeSummary(shared, 1, '11.00'), spent: '10.00' },
        envelopeSummary(holidays, 0, null),
      ],
    };
    renderAt();
    const near = await screen.findByRole('button', { name: 'Near limit' });
    expect(near).toHaveAttribute('aria-pressed', 'false');

    const list = within(screen.getByRole('region', { name: 'Envelopes' }));
    await userEvent.click(near);
    expect(near).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Change limit for Everyday' })).toBeInTheDocument();
    expect(list.queryByText('Holidays')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Over limit' }));
    expect(screen.getByText('No envelopes over the limit.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(list.getByText('Holidays')).toBeInTheDocument();
  });
});

describe('Spending by envelope', () => {
  const thisMonth = currentMonth();
  const spent = (id: string, amount: string) => ({
    ...envelopeSummary({ ...shared, id, name: `Envelope ${id}` }, 1, null),
    spent: amount,
  });
  const renderChart = async () => {
    server.use(
      http.get(`${BASE}/api/budget/summary`, ({ request }) => {
        const month = new URL(request.url).searchParams.get('month');
        return HttpResponse.json({
          month,
          scope: 'shared',
          currency: 'PLN',
          totalSpent: '96.00',
          expenseCount: 5,
          envelopes:
            month === thisMonth
              ? [
                  spent('a', '40.00'),
                  spent('b', '30.00'),
                  spent('c', '20.00'),
                  spent('d', '5.00'),
                  spent('e', '1.00'),
                ]
              : [],
          categories: [],
        });
      }),
    );
    renderAt();
    return screen.findByRole('table', { name: 'Spending by envelope' });
  };
  const bars = (month: string) =>
    screen.getByTestId(`spending-${month}`).querySelectorAll('[data-bars] > span');

  it('adds the smaller envelopes up as Other', async () => {
    const table = await renderChart();

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((c) => c.textContent),
    ).toEqual(['Month', 'Envelope a', 'Envelope b', 'Envelope c', 'Other', 'Total']);
    const row = within(table).getAllByRole('row').at(-1);
    const cells = [...(row?.querySelectorAll('td') ?? [])];
    expect(cells.map((c) => c.textContent.replace(/[^\d.]/g, ''))).toEqual([
      '40.00',
      '30.00',
      '20.00',
      '6.00',
      '96.00',
    ]);
    expect(bars(thisMonth)).toHaveLength(4);
  });

  it('names the envelope beside each amount for the stacked phone layout', async () => {
    const table = await renderChart();

    const row = within(table).getAllByRole('row').at(-1);
    expect(
      [...(row?.querySelectorAll('td > [aria-hidden]') ?? [])].map((l) => l.textContent),
    ).toEqual(['Envelope a', 'Envelope b', 'Envelope c', 'Other', 'Total']);
  });

  it('shows the amounts to everyone through a disclosure', async () => {
    const table = await renderChart();
    expect(screen.getByRole('img', { name: /spending by envelope/i })).toBeInTheDocument();
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(table).not.toBeVisible();

    await userEvent.click(screen.getByText('Show amounts'));

    expect(table).toBeVisible();
    expect(table.closest('.sr-only')).toBeNull();
  });

  it('outlines every bar and leaves months without spending as gaps', async () => {
    const table = await renderChart();

    expect(within(table).getAllByRole('row')).toHaveLength(7);
    for (const bar of bars(thisMonth)) expect(bar).toHaveClass('border', 'border-muted-foreground');
    expect(bars(shiftMonth(thisMonth, -5))).toHaveLength(0);
  });

  it('writes a total above each bar, a zero for a month without spending', async () => {
    await renderChart();

    const total = (back: number) =>
      screen.getByTestId(`spending-${shiftMonth(thisMonth, back)}`).querySelector('p');
    expect(total(0)).toBeVisible();
    expect(total(0)).toHaveTextContent('96');
    expect(total(-5)).toHaveTextContent('0');
    // The table says the totals to a screen reader, so these stay silent.
    expect(total(0)).toHaveAttribute('aria-hidden', 'true');
  });

  it('stacks the amounts by the width of the card, which a second column narrows', async () => {
    const table = await renderChart();

    expect(table.parentElement).toHaveClass('@container', 'overflow-x-auto');
    expect(table).toHaveClass('@max-xl:block');
  });

  it('highlights only the selected month', async () => {
    await renderChart();

    const highlighted = [-5, -4, -3, -2, -1, 0].filter((back) =>
      screen
        .getByTestId(`spending-${shiftMonth(thisMonth, back)}`)
        .querySelector(':scope > p > span')
        ?.classList.contains('font-bold'),
    );
    expect(highlighted).toEqual([0]);
  });
});
