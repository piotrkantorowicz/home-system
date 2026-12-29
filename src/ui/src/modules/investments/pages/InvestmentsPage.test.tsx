import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';
import { todayInWarsaw } from '../lib/dates';
import { rangeFrom } from '../lib/netWorth';

import InvestmentsPage from './InvestmentsPage';

import type { Wallet } from '../types';
import type { FakeHouseholdState } from '@/test/utils/householdState';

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
const xtb: Wallet = {
  id: 'w1',
  name: 'XTB main',
  institution: 'XTB',
  kind: 'Brokerage',
  currency: 'PLN',
  visibility: 'Shared',
  ownerPersonId: 'me',
  ownerName: 'Alex',
  isArchived: false,
  version: 7,
  createdAt: '2026-10-02T10:00:00Z',
  canChangeVisibility: true,
  canDelete: false,
  latestBalance: '12450.10',
  latestAsOf: '2026-09-30',
  latestBalancePln: '12450.10',
  previousBalance: null,
  changeSincePrevious: null,
  rate: null,
  rateMissing: false,
};
const ike: Wallet = {
  ...xtb,
  id: 'w2',
  name: 'Retirement',
  kind: 'IKE',
  currency: 'EUR',
  latestBalance: null,
  latestAsOf: null,
  latestBalancePln: null,
};
const kidSavings: Wallet = {
  ...xtb,
  id: 'w3',
  name: 'Sam savings',
  kind: 'Savings',
  visibility: 'Private',
  ownerPersonId: 'kid',
  ownerName: 'Sam',
};
const beaShared: Wallet = {
  ...xtb,
  id: 'w4',
  name: 'Joint deposit',
  kind: 'Savings',
  ownerPersonId: 'bea',
  ownerName: 'Bea',
  canChangeVisibility: false,
  canDelete: false,
};
const oldDeposit: Wallet = { ...xtb, id: 'w5', name: 'Old deposit', isArchived: true };

let client: QueryClient;
let wallets: Wallet[];
let netWorth: Record<string, unknown>;
let netWorthScopes: string[];
let historyQueries: URLSearchParams[];

const year = Number(todayInWarsaw().slice(0, 4));
const history = [
  { date: `${String(year - 1)}-11-30`, total: '90000.00', incomplete: false },
  { date: `${String(year - 1)}-12-31`, total: '100000.00', incomplete: false },
  { date: todayInWarsaw(), total: '112500.00', incomplete: false },
];

function renderPage(url = '/') {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[url]}>
            <InvestmentsPage />
          </MemoryRouter>
        </ToastProvider>
      </HouseholdStateContext>
    </Wrapper>,
  );
}

async function openEdit(name: string) {
  await userEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return screen.findByRole('dialog');
}

beforeEach(() => {
  initI18n([investmentsModule]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  household.myRole = 'Owner';
  wallets = [xtb, ike, kidSavings, beaShared, oldDeposit];
  netWorthScopes = [];
  historyQueries = [];
  netWorth = {
    asOf: todayInWarsaw(),
    scope: 'household',
    total: '112500.00',
    incomplete: false,
    byKind: [
      { kind: 'Brokerage', total: '90000.00' },
      { kind: 'IKE', total: '22500.00' },
    ],
    byOwner: [],
    wallets: [],
    ratesUsed: [],
    invested: null,
    gain: null,
  };
  server.use(
    http.get(`${BASE}/api/investments/net-worth`, ({ request }) => {
      const scope = new URL(request.url).searchParams.get('scope') ?? '';
      netWorthScopes.push(scope);
      return HttpResponse.json({ ...netWorth, scope });
    }),
    http.get(`${BASE}/api/investments/net-worth/history`, ({ request }) => {
      historyQueries.push(new URL(request.url).searchParams);
      return HttpResponse.json({ scope: 'household', points: history });
    }),
    http.get(`${BASE}/api/investments/wallets`, () =>
      HttpResponse.json({ items: wallets, totalCount: wallets.length, page: 1, pageSize: 100 }),
    ),
  );
});

describe('investmentsModule', () => {
  it('exposes the net worth nav item and an index route under its base path', () => {
    expect(investmentsModule.basePath).toBe('/investments');
    expect(investmentsModule.navItems.map((item) => item.href)).toEqual(['/investments']);
    expect(investmentsModule.routes[0]?.children?.[0]?.index).toBe(true);
  });
});

describe('InvestmentsPage net worth', () => {
  it('shows invested capital and gain with its percent', async () => {
    netWorth = { ...netWorth, invested: '100000.00', gain: '12500.00' };
    renderPage();

    expect((await screen.findByText('Invested')).parentElement).toHaveTextContent(/100.000.00 PLN/);
    expect(screen.getByText('Gain').parentElement).toHaveTextContent(/\+12.500.00 PLN \(\+12.5%\)/);
  });

  it('shows a loss with its sign and colour', async () => {
    netWorth = { ...netWorth, invested: '100000.00', gain: '-5000.00' };
    renderPage();

    const loss = await screen.findByText(/5.000.00 PLN/, { selector: 'dd span' });
    expect(loss).toHaveTextContent(/[−-]5.000.00 PLN \([−-]5%\)/);
    expect(loss).toHaveClass('text-destructive');
  });

  it('shows no invested or gain without contributions', async () => {
    renderPage();

    expect(await screen.findByTestId('net-worth-total')).toBeInTheDocument();
    expect(screen.queryByText('Invested')).not.toBeInTheDocument();
    expect(screen.queryByText('Gain')).not.toBeInTheDocument();
  });

  it('shows the gain of a wallet with contributions', async () => {
    netWorth = {
      ...netWorth,
      wallets: [{ id: 'w1', gainPln: '250.00' }],
    };
    renderPage();

    const row = (await screen.findByRole('link', { name: 'XTB main' })).closest('li');
    if (!row) throw new Error('no row');
    expect(row).toHaveTextContent(/Gain \+250.00 PLN/);
    const other = screen.getByRole('link', { name: 'Retirement' }).closest('li');
    expect(other).not.toHaveTextContent('Gain');
  });

  it('shows the household total and its change over the last year', async () => {
    renderPage();

    expect(await screen.findByTestId('net-worth-total')).toHaveTextContent(/112.500.00 PLN/);
    expect(await screen.findByText(/\+22.500.00 PLN \(\+25%\) · 1Y/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '1Y' })).toBeChecked();
    expect(screen.getByText('Household net worth')).toBeInTheDocument();
  });

  it('asks for the range in the URL and switches it, keeping the scope', async () => {
    renderPage('/?range=6m&scope=mine');

    expect(await screen.findByRole('radio', { name: '6M' })).toBeChecked();
    const to = todayInWarsaw();
    expect(historyQueries.at(-1)?.get('from')).toBe(rangeFrom(to, '6m'));
    expect(historyQueries.at(-1)?.has('to')).toBe(false);

    await userEvent.click(screen.getByRole('radio', { name: 'All' }));

    expect(await screen.findByText(/· All/, { selector: 'span' })).toBeInTheDocument();
    expect(historyQueries.at(-1)?.get('from')).toBe(rangeFrom(to, 'all'));
    expect(historyQueries.at(-1)?.get('scope')).toBe('mine');
  });

  it('falls back to 1Y for an unknown range in the URL', async () => {
    renderPage('/?range=bogus');

    expect(await screen.findByRole('radio', { name: '1Y' })).toBeChecked();
    expect(historyQueries.at(-1)?.get('from')).toBe(rangeFrom(todayInWarsaw(), '1y'));
  });

  it('draws no chart when one point remains after trimming the empty months', async () => {
    server.use(
      http.get(`${BASE}/api/investments/net-worth/history`, () =>
        HttpResponse.json({
          scope: 'household',
          points: [
            { date: `${String(year - 1)}-10-31`, total: '0.00', incomplete: false },
            { date: todayInWarsaw(), total: '112500.00', incomplete: false },
          ],
        }),
      ),
    );
    renderPage('/?range=all');

    expect(await screen.findByTestId('net-worth-total')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('net-worth-chart-loading')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('figure', { name: 'Net worth over time' })).not.toBeInTheDocument();
  });

  it('reports a failed history request with a retry, without the previous change', async () => {
    let failing = true;
    server.use(
      http.get(`${BASE}/api/investments/net-worth/history`, ({ request }) => {
        const from = new URL(request.url).searchParams.get('from');
        return failing && from === rangeFrom(todayInWarsaw(), '6m')
          ? HttpResponse.json({ title: 'Boom' }, { status: 500 })
          : HttpResponse.json({ scope: 'household', points: history });
      }),
    );
    renderPage();
    expect(await screen.findByText(/· 1Y/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('radio', { name: '6M' }));

    expect(await screen.findByText("Couldn't load net worth history.")).toBeInTheDocument();
    expect(screen.queryByText(/· (1Y|6M)/)).not.toBeInTheDocument();
    expect(screen.queryByRole('figure', { name: 'Net worth over time' })).not.toBeInTheDocument();

    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/· 6M/)).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Net worth over time' })).toBeInTheDocument();
  });

  it('hides the change when the range starts before the first balance', async () => {
    server.use(
      http.get(`${BASE}/api/investments/net-worth/history`, () =>
        HttpResponse.json({
          scope: 'household',
          points: [{ date: `${String(year - 1)}-10-31`, total: '0.00', incomplete: false }],
        }),
      ),
    );
    renderPage();

    expect(await screen.findByTestId('net-worth-total')).toBeInTheDocument();
    expect(screen.queryByText(/· 1Y/)).not.toBeInTheDocument();
  });

  it('switches to my net worth', async () => {
    renderPage();

    await userEvent.click(await screen.findByRole('radio', { name: 'Mine' }));

    expect(await screen.findByText('My net worth')).toBeInTheDocument();
    expect(netWorthScopes).toContain('mine');
    expect(screen.getByRole('radio', { name: 'Mine' })).toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'Whose net worth' })).toBeInTheDocument();
  });

  it('names the wallets left out for lack of a rate', async () => {
    netWorth = {
      ...netWorth,
      incomplete: true,
      wallets: [
        {
          id: 'w2',
          name: 'Retirement',
          kind: 'IKE',
          currency: 'EUR',
          balance: '10.00',
          balanceAsOf: '2026-09-01',
          balancePln: null,
          rateMissing: true,
        },
      ],
    };
    renderPage();

    expect(
      await screen.findByText(
        /Not included in the total or the gain for lack of an NBP exchange rate: Retirement/,
      ),
    ).toBeInTheDocument();
  });

  it('breaks the total down by kind with shares', async () => {
    renderPage();

    const breakdown = await screen.findByRole('region', { name: 'By kind' });
    expect(within(breakdown).getByText('80%')).toBeInTheDocument();
    expect(within(breakdown).getByText('20%')).toBeInTheDocument();
  });

  it('shows each wallet change since the previous balance, toned, blank without one', async () => {
    wallets = [
      { ...xtb, previousBalance: '10000.00', changeSincePrevious: '2450.10' },
      { ...kidSavings, previousBalance: '15000.00', changeSincePrevious: '-2549.90' },
      { ...beaShared, previousBalance: '12450.10', changeSincePrevious: '0.00' },
      {
        ...ike,
        id: 'w6',
        name: 'From zero',
        latestBalance: '5.00',
        previousBalance: '0.00',
        changeSincePrevious: '5.00',
      },
      ike,
    ];
    renderPage();

    const row = async (name: string) => {
      const item = (await screen.findByRole('link', { name })).closest('li');
      if (!item) throw new Error('wallet row not found');
      return within(item);
    };
    const pill = async (name: string) =>
      (await row(name)).getByText('vs previous balance').previousElementSibling;

    expect(await pill('XTB main')).toHaveTextContent('+24.5%');
    expect(await pill('XTB main')).toHaveClass('text-good');
    expect(await pill('Sam savings')).toHaveTextContent('−17%');
    expect(await pill('Sam savings')).toHaveClass('text-over');
    expect(await pill('Joint deposit')).toHaveTextContent(/^0%$/);
    expect(await pill('Joint deposit')).toHaveClass('text-muted-foreground');
    for (const name of ['From zero', 'Retirement'])
      expect((await row(name)).queryByText(/%/)).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'vs previous balance'],
    ['pl', 'względem poprzedniego salda'],
  ])('says in %s what the change is compared with, once', async (lang, caption) => {
    wallets = [{ ...xtb, previousBalance: '10000.00', changeSincePrevious: '2450.10' }];
    await i18next.changeLanguage(lang);
    try {
      renderPage();

      const item = (await screen.findByRole('link', { name: 'XTB main' })).closest('li');
      if (!item) throw new Error('wallet row not found');
      const captions = within(item).getAllByText(/previous balance|poprzedniego salda/);
      expect(captions).toHaveLength(1);
      expect(captions[0]).toHaveTextContent(caption);
      expect(captions[0]).not.toHaveClass('sr-only');
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });

  it('shows the change without the deposit: 1100, deposit 200, then 1320 is about +2%', async () => {
    wallets = [
      {
        ...xtb,
        latestBalance: '1320.00',
        previousBalance: '1100.00',
        changeSincePrevious: '20.00',
      },
    ];
    renderPage();

    expect(await screen.findByText('+1.8%')).toBeInTheDocument();
  });

  it('asks for a new balance instead of a loss, and names the wallets left out of the gain', async () => {
    const wallet = { balance: '1100.00', balanceOutdated: false, gainPln: null };
    netWorth = {
      ...netWorth,
      invested: null,
      gain: null,
      wallets: [
        { ...wallet, id: 'w1', name: 'XTB main', invested: '200.00', balanceOutdated: true },
        { ...wallet, id: 'w3', name: 'Sam savings', invested: null },
      ],
    };
    renderPage();

    expect(await screen.findByText('Update the balance to see the gain')).toBeInTheDocument();
    expect(
      screen.getByText('Not in the gain until the balance is updated: XTB main.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Not in the gain, no deposits or withdrawals recorded: Sam savings.'),
    ).toBeInTheDocument();
  });

  it('flags a wallet whose latest balance is older than 45 days', async () => {
    // Day arithmetic on the Warsaw calendar date, so a DST change inside the window or a run near
    // midnight cannot turn 46 days into 45.
    const old = new Date(`${todayInWarsaw()}T00:00:00Z`);
    old.setUTCDate(old.getUTCDate() - 46);
    wallets = [
      { ...xtb, latestAsOf: old.toISOString().slice(0, 10) },
      { ...ike, latestAsOf: todayInWarsaw() },
    ];
    renderPage();

    expect(await screen.findByText('Updated 46 days ago')).toBeInTheDocument();
    expect(screen.getAllByText(/Updated \d+ days? ago/)).toHaveLength(1);
  });
});

describe('InvestmentsPage', () => {
  it('explains wallets and offers to add one when there are none', async () => {
    wallets = [];
    renderPage();

    expect(await screen.findByText('No wallets yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add wallet' })).toBeInTheDocument();
  });

  it('groups active wallets by kind with a count, and keeps archived ones apart', async () => {
    renderPage();

    const savings = await screen.findByRole('region', { name: 'Savings · 2' });
    expect(within(savings).getByText('Sam savings')).toBeInTheDocument();
    expect(within(savings).getByText('Private')).toBeInTheDocument();
    expect(within(savings).getByText(/Owner: Sam/)).toBeInTheDocument();
    expect(within(savings).getByText(/Owner: Bea/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Brokerage · 1' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'IKE · 1' })).toBeInTheDocument();
    expect(screen.getByText('Archived · 1')).toBeInTheDocument();
  });

  it('links each wallet to its detail page and shows its latest balance', async () => {
    renderPage();

    const link = await screen.findByRole('link', { name: 'XTB main' });
    expect(link).toHaveAttribute('href', '/investments/wallets/w1');
    const row = link.closest('li');
    if (!row) throw new Error('wallet row not found');
    expect(within(row).getByText(/12.450.10 PLN/)).toBeInTheDocument();
    const ikeRow = screen.getByRole('link', { name: 'Retirement' }).closest('li');
    if (!ikeRow) throw new Error('wallet row not found');
    expect(within(ikeRow).getByText('No balance yet')).toBeInTheDocument();
  });

  it('creates a wallet for a managed member, never for another adult', async () => {
    const create = vi.fn();
    server.use(
      http.post(`${BASE}/api/investments/wallets`, async ({ request }) => {
        create(await request.json());
        return HttpResponse.json({ ...kidSavings, id: 'new' }, { status: 201 });
      }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Add wallet' }));
    const owner = screen.getByLabelText('Owner');
    expect([...owner.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['You', 'Sam']);
    await userEvent.type(screen.getByLabelText('Name'), 'Sam PPK');
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'PPK');
    await userEvent.selectOptions(screen.getByLabelText('Institution'), 'Allianz');
    await userEvent.selectOptions(owner, 'kid');
    await userEvent.selectOptions(screen.getByLabelText('Who can see it'), 'Private');
    expect(screen.getByText(/visible only to their owner/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        name: 'Sam PPK',
        institution: 'Allianz',
        kind: 'PPK',
        currency: 'PLN',
        visibility: 'Private',
        ownerPersonId: 'kid',
      });
    });
  });

  it('lists a new wallet at once, also while the refresh hangs', async () => {
    wallets = [];
    server.use(
      http.post(`${BASE}/api/investments/wallets`, () =>
        HttpResponse.json({ ...xtb, id: 'new', name: 'First one' }, { status: 201 }),
      ),
    );
    renderPage();
    await screen.findByText('No wallets yet');
    server.use(
      http.get(`${BASE}/api/investments/wallets`, () => new Promise<never>(() => undefined)),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Add wallet' }));
    await userEvent.type(screen.getByLabelText('Name'), 'First one');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('link', { name: /First one/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('No wallets yet')).not.toBeInTheDocument();
  });

  it('lets a child add a wallet only for themselves, private by default', async () => {
    household.myRole = 'Child';
    wallets = [];
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Add wallet' }));

    const owner = screen.getByLabelText('Owner');
    expect([...owner.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['You']);
    const visibility = screen.getByLabelText('Who can see it');
    expect(visibility).toHaveValue('Private');
    expect([...visibility.querySelectorAll('option')].map((o) => o.value)).toEqual(['Private']);
  });

  it.each([
    ['Private', ['Private']],
    ['Shared', ['Shared', 'Private']],
  ] as const)('offers a child who edits a %s wallet only %j', async (saved, offered) => {
    household.myRole = 'Child';
    wallets = [{ ...ike, visibility: saved }];
    renderPage();

    const dialog = await openEdit('Retirement');

    const visibility = within(dialog).getByLabelText('Who can see it');
    expect(visibility).toHaveValue(saved);
    expect([...visibility.querySelectorAll('option')].map((o) => o.value)).toEqual(offered);
  });

  it('says that the permission is missing when a new wallet is refused', async () => {
    server.use(
      http.post(`${BASE}/api/investments/wallets`, () => new HttpResponse(null, { status: 403 })),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Add wallet' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Sam PPK');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('You do not have permission to do this.')).toBeVisible();
    expect(screen.queryByText("Couldn't save. Try again.")).not.toBeInTheDocument();
  });

  it('validates the name before sending', async () => {
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Add wallet' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
  });

  it('says at the name when another wallet already has it', async () => {
    server.use(
      http.post(`${BASE}/api/investments/wallets`, () =>
        HttpResponse.json({ code: 'investments.duplicate_wallet_name' }, { status: 422 }),
      ),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Add wallet' }));
    await userEvent.type(screen.getByLabelText('Name'), 'xtb main');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/Another wallet already has this name/)).toBeVisible();
    expect(screen.getByLabelText('Name')).toBeInvalid();
    expect(screen.getByLabelText('Name')).toHaveValue('xtb main');
  });

  it('edits name and visibility with the version; owner and currency are read-only', async () => {
    const update = vi.fn();
    server.use(
      http.put(`${BASE}/api/investments/wallets/w2`, async ({ request }) => {
        update(await request.json());
        return HttpResponse.json({ ...ike, name: 'IKE', version: 8 });
      }),
    );
    renderPage();

    const dialog = await openEdit('Retirement');
    for (const label of ['Owner', 'Currency'])
      expect(within(dialog).getByLabelText(label)).toBeDisabled();
    expect(within(dialog).getByLabelText('Kind')).toHaveValue('IKE');
    const name = within(dialog).getByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'IKE');
    await userEvent.selectOptions(within(dialog).getByLabelText('Who can see it'), 'Private');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith({
        name: 'IKE',
        institution: ike.institution,
        kind: 'IKE',
        visibility: 'Private',
        version: 7,
      });
    });
  });

  it("keeps visibility read-only on another adult's shared wallet", async () => {
    const update = vi.fn();
    server.use(
      http.put(`${BASE}/api/investments/wallets/w4`, async ({ request }) => {
        update(await request.json());
        return HttpResponse.json(beaShared);
      }),
    );
    renderPage();

    const dialog = await openEdit('Joint deposit');
    expect(within(dialog).getByLabelText('Who can see it')).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith({
        name: 'Joint deposit',
        institution: beaShared.institution,
        kind: beaShared.kind,
        visibility: 'Shared',
        version: 7,
      });
    });
  });

  it('restores an archived wallet', async () => {
    const restore = vi.fn();
    server.use(
      http.post(`${BASE}/api/investments/wallets/w5/restore`, () => {
        restore();
        return HttpResponse.json({ ...oldDeposit, isArchived: false });
      }),
    );
    renderPage();

    await userEvent.click(await screen.findByText('Archived · 1'));
    await userEvent.click(screen.getByRole('button', { name: 'Restore Old deposit' }));

    await waitFor(() => {
      expect(restore).toHaveBeenCalledOnce();
    });
  });
});

describe('InvestmentsPage restoring', () => {
  /** Restores for real in the fake list, so the row moves as it does in the app. */
  function serveRestore(answered: Promise<void> = Promise.resolve()) {
    server.use(
      http.post(`${BASE}/api/investments/wallets/w5/restore`, async () => {
        await answered;
        const restored = { ...oldDeposit, isArchived: false };
        wallets = wallets.map((w) => (w.id === 'w5' ? restored : w));
        return HttpResponse.json(restored);
      }),
    );
  }

  async function restoreWithKeyboard(summary: string) {
    await userEvent.click(await screen.findByText(summary));
    screen.getByRole('button', { name: 'Restore Old deposit' }).focus();
    await userEvent.keyboard('{Enter}');
  }

  it('moves focus to the restored wallet when the archived section goes', async () => {
    serveRestore();
    renderPage();

    await restoreWithKeyboard('Archived · 1');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Old deposit' })).toHaveFocus();
    });
    expect(screen.queryByText(/^Archived ·/)).not.toBeInTheDocument();
  });

  it('moves focus to the restored wallet while others stay archived', async () => {
    wallets = [xtb, oldDeposit, { ...ike, isArchived: true }];
    serveRestore();
    renderPage();

    await restoreWithKeyboard('Archived · 2');

    expect(await screen.findByText('Archived · 1')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Old deposit' })).toHaveFocus();
    });
  });

  it('leaves the focus alone when the person has moved on', async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    serveRestore(promise);
    renderPage();
    await restoreWithKeyboard('Archived · 1');
    const add = screen.getByRole('button', { name: 'Add wallet' });
    add.focus();

    resolve(undefined);

    expect(await screen.findByText('Wallet restored.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/^Archived ·/)).not.toBeInTheDocument();
    });
    expect(add).toHaveFocus();
  });
});

describe('InvestmentsPage archiving', () => {
  /** Archives for real in the fake list, so the row moves as it does in the app. */
  function serveArchive(archive: (id: string) => void) {
    server.use(
      http.post(`${BASE}/api/investments/wallets/:id/archive`, ({ params }) => {
        const id = String(params.id);
        archive(id);
        wallets = wallets.map((w) => (w.id === id ? { ...w, isArchived: true } : w));
        return HttpResponse.json({ ...xtb, id, isArchived: true });
      }),
    );
  }

  async function chooseArchive(name: string, menu = 'Actions for', item = 'Archive') {
    await userEvent.click(await screen.findByRole('button', { name: `${menu} ${name}` }));
    await userEvent.click(await screen.findByRole('menuitem', { name: item }));
    return screen.findByRole('dialog');
  }

  it('asks first, naming the wallet and saying it leaves net worth', async () => {
    const archive = vi.fn();
    serveArchive(archive);
    renderPage();

    const dialog = await chooseArchive('XTB main');

    expect(dialog).toHaveAccessibleName('Archive XTB main?');
    expect(dialog).toHaveAccessibleDescription(/It leaves net worth from today/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Actions for XTB main' })).toHaveFocus();
    });
    expect(archive).not.toHaveBeenCalled();
  });

  it('archives that wallet on confirm and moves focus to the archived list', async () => {
    const archive = vi.fn();
    serveArchive(archive);
    renderPage();

    const dialog = await chooseArchive('Retirement');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    expect(await screen.findByText('Wallet archived.')).toBeInTheDocument();
    expect(archive).toHaveBeenCalledExactlyOnceWith('w2');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Archived · 2')).toHaveFocus();
    });
    expect(screen.getByText(/Archived wallets don't count in net worth/)).toBeInTheDocument();
  });

  it('closes and focuses a first archived section while the refresh hangs', async () => {
    wallets = [xtb, ike];
    serveArchive(vi.fn());
    renderPage();
    const dialog = await chooseArchive('Retirement');
    server.use(
      http.get(`${BASE}/api/investments/wallets`, () => new Promise<never>(() => undefined)),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() => {
      expect(screen.getByText('Archived · 1')).toHaveFocus();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays open with the error when archiving fails', async () => {
    server.use(
      http.post(
        `${BASE}/api/investments/wallets/w1/archive`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderPage();

    const dialog = await chooseArchive('XTB main');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Couldn't archive the wallet. Try again.",
    );
    expect(within(dialog).getByRole('button', { name: 'Archive' })).toBeEnabled();
  });

  it('does not offer another try when the wallet is out of reach', async () => {
    server.use(
      http.post(
        `${BASE}/api/investments/wallets/w1/archive`,
        () => new HttpResponse(null, { status: 403 }),
      ),
    );
    renderPage();

    const dialog = await chooseArchive('XTB main');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('This wallet is no longer available to you');
    expect(alert).not.toHaveTextContent('Try again');
    expect(within(dialog).getByRole('button', { name: 'Archive' })).toBeDisabled();
  });

  it('drops an old restore error once another wallet is being archived', async () => {
    serveArchive(vi.fn());
    server.use(
      http.post(
        `${BASE}/api/investments/wallets/w5/restore`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderPage();
    await userEvent.click(await screen.findByText('Archived · 1'));
    await userEvent.click(screen.getByRole('button', { name: 'Restore Old deposit' }));
    await screen.findByText("Couldn't restore the wallet. Try again.");

    const dialog = await chooseArchive('XTB main');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    expect(await screen.findByText('Wallet archived.')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't restore the wallet. Try again.")).not.toBeInTheDocument();
  });

  it('asks in Polish', async () => {
    await i18next.changeLanguage('pl');
    try {
      renderPage();

      const dialog = await chooseArchive('XTB main', 'Akcje dla', 'Archiwizuj');

      expect(dialog).toHaveAccessibleName('Zarchiwizować portfel XTB main?');
      expect(dialog).toHaveAccessibleDescription(/nie będzie liczony do majątku netto/);
      expect(screen.getByText(/Zarchiwizowane portfele nie liczą się/)).toBeInTheDocument();
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });
});

it('shows a child only their own net worth, whatever the address says', async () => {
  household.myRole = 'Child';
  renderPage('/?scope=household');

  expect(await screen.findByRole('heading', { name: 'Wallets' })).toBeInTheDocument();
  await waitFor(() => {
    expect(netWorthScopes).toEqual(['mine']);
  });
  expect(historyQueries.at(-1)?.get('scope')).toBe('mine');
  expect(screen.queryByRole('radiogroup', { name: 'Whose net worth' })).not.toBeInTheDocument();
});
