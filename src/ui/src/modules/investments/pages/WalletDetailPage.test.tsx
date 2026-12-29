import { ToastProvider } from '@shared/context/ToastContext';
import { formatDate } from '@shared/lib/format';
import { initI18n } from '@shared/lib/i18n';
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { delay, http, HttpResponse } from 'msw';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';
import { todayInWarsaw } from '../lib/dates';

import WalletDetailPage from './WalletDetailPage';

import type { Wallet } from '../types';
import type { FakeHouseholdState } from '@/test/utils/householdState';

import { server } from '@/test/mocks/server';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

const household: FakeHouseholdState = {
  household: { id: 'h1' },
  myRole: 'Owner',
  myPersonId: 'me',
  members: [{ personId: 'me', displayName: 'Alex', role: 'Owner', isManaged: false }],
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
  version: 3,
  createdAt: '2026-09-01T10:00:00Z',
  canChangeVisibility: true,
  canDelete: false,
  latestBalance: '300.00',
  latestAsOf: '2026-09-01',
  latestBalancePln: '300.00',
  previousBalance: null,
  changeSincePrevious: null,
  rate: null,
  rateMissing: false,
};
const history = [
  { asOf: '2026-09-01', amount: '300.00', previousAmount: '350.50', change: '-50.50', note: 'dip' },
  { asOf: '2026-08-31', amount: '350.50', previousAmount: null, change: null, note: null },
].map((s) => ({
  ...s,
  recordedByName: 'Alex',
  recordedAt: '2026-09-01T10:00:00Z',
  updatedAt: '2026-09-01T10:00:00Z',
  amountPln: s.amount,
  rate: null,
  rateMissing: false,
}));

interface Contribution {
  id: string;
  date: string;
  direction: string;
  amount: string;
  note: string | null;
}
let contributions: Contribution[];

function contribution(c: Contribution) {
  return { ...c, recordedByName: 'Alex', recordedAt: '2026-09-01T10:00:00Z', version: 7 };
}

/** Net deposits as the server sums them: `null` when none. */
function invested(): string | null {
  if (contributions.length === 0) return null;
  const minor = contributions.reduce(
    (sum, c) => sum + (c.direction === 'Deposit' ? 1 : -1) * Math.round(Number(c.amount) * 100),
    0,
  );
  return (minor / 100).toFixed(2);
}

function rowAt(rows: HTMLElement[], index: number): HTMLElement {
  const row = rows[index];
  if (!row) throw new Error(`no row ${String(index)}`);
  return row;
}

let client: QueryClient;
let wallet: Wallet | null;

function renderPage() {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/investments/wallets/w1']}>
            <Routes>
              <Route path="/investments/wallets/:id" element={<WalletDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdStateContext>
    </Wrapper>,
  );
}

beforeEach(() => {
  initI18n([investmentsModule]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  wallet = xtb;
  contributions = [];
  server.use(
    http.get(`${BASE}/api/investments/wallets/w1/contributions`, () =>
      HttpResponse.json({
        items: contributions.map(contribution),
        totalCount: contributions.length,
        page: 1,
        pageSize: 20,
      }),
    ),
    http.get(`${BASE}/api/investments/net-worth`, () =>
      HttpResponse.json({
        asOf: '2026-09-02',
        scope: 'household',
        total: '300.00',
        incomplete: false,
        byKind: [],
        byOwner: [],
        ratesUsed: [],
        invested: invested(),
        gain: null,
        wallets: wallet?.isArchived
          ? []
          : [
              {
                id: 'w1',
                name: 'XTB main',
                kind: 'Brokerage',
                currency: 'PLN',
                balance: '300.00',
                balanceAsOf: '2026-09-01',
                balancePln: '300.00',
                rateMissing: false,
                invested: invested(),
                investedPln: invested(),
                gainPln: null,
                balanceOutdated: contributions.some((c) => c.date > '2026-09-01'),
              },
            ],
      }),
    ),
    http.get(`${BASE}/api/investments/wallets/w1`, () =>
      wallet ? HttpResponse.json(wallet) : new HttpResponse(null, { status: 404 }),
    ),
    http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () =>
      HttpResponse.json({ items: history, totalCount: history.length, page: 1, pageSize: 20 }),
    ),
  );
});

describe('WalletDetailPage', () => {
  it('shows the latest balance in the wallet currency', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: 'XTB main' })).toBeInTheDocument();
    expect(screen.getByText('Latest balance').parentElement).toHaveTextContent('300.00 PLN');
  });

  it('shows the PLN value of a foreign wallet with the NBP rate used', async () => {
    wallet = {
      ...xtb,
      currency: 'EUR',
      latestBalancePln: '1279.80',
      rate: { mid: '4.266000', effectiveDate: '2026-08-29', tableNo: '167/A/NBP/2026' },
    };
    renderPage();

    expect(await screen.findByText(/≈ 1.279.80 PLN/)).toBeInTheDocument();
    expect(
      screen.getByText(/1 EUR = 4.266000 PLN · NBP table 167\/A\/NBP\/2026/),
    ).toBeInTheDocument();
  });

  it('says when a foreign balance has no NBP rate yet', async () => {
    wallet = { ...xtb, currency: 'USD', latestBalancePln: null, rateMissing: true };
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () =>
        HttpResponse.json({
          items: history.map((h) => ({ ...h, amountPln: null, rateMissing: true })),
          totalCount: history.length,
          page: 1,
          pageSize: 20,
        }),
      ),
    );
    renderPage();

    expect(
      await screen.findByText(/No NBP exchange rate yet/, { selector: 'p' }),
    ).toBeInTheDocument();
    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    expect(rowAt(rows, 1)).toHaveTextContent(/—No NBP exchange rate/);
  });

  it('shows each balance with its change from the previous one', async () => {
    renderPage();

    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    expect(rows[1]).toHaveTextContent(/[−-]50.50 PLN/);
    expect(rows[2]).toHaveTextContent('—');
  });

  it('has a PLN column only for a foreign wallet, where it does not repeat the balance', async () => {
    renderPage();

    const table = await screen.findByRole('table');
    expect(within(table).queryByRole('columnheader', { name: 'PLN' })).not.toBeInTheDocument();
  });

  it('says that the balance history could not be loaded, not the net worth', async () => {
    server.use(
      http.get(
        `${BASE}/api/investments/wallets/w1/snapshots`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderPage();

    expect(await screen.findByText("Couldn't load the history.")).toBeInTheDocument();
  });

  it('records a balance typed with a decimal comma for today', async () => {
    const put = vi.fn();
    server.use(
      http.put(
        `${BASE}/api/investments/wallets/w1/snapshots/:asOf`,
        async ({ request, params }) => {
          put(params.asOf, await request.json());
          return HttpResponse.json(
            { asOf: params.asOf, amount: '12450.10', note: null, created: true },
            { status: 201 },
          );
        },
      ),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Balance (PLN)'), '12 450,1');
    await userEvent.click(screen.getByRole('button', { name: 'Save balance' }));

    await waitFor(() => {
      expect(put).toHaveBeenCalledWith(todayInWarsaw(), { amount: '12450.1', note: null });
    });
  });

  it('keeps Save off while a save is in flight, also after the date changes', async () => {
    let answer: (() => void) | undefined;
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, async ({ params }) => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.json({ asOf: params.asOf, amount: '5', note: null, created: true });
      }),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Balance (PLN)'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save balance' }));
    fireEvent.change(screen.getByLabelText('Date', { selector: '#balance-date' }), {
      target: { value: '2026-08-31' },
    });

    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await waitFor(() => {
      expect(answer).toBeDefined();
    });
    answer?.();
    expect(await screen.findByText('Balance saved.')).toBeInTheDocument();
  });

  it('rejects an amount with more than two decimals before sending', async () => {
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, () => {
        put();
        return HttpResponse.json({});
      }),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Balance (PLN)'), '1,234');
    await userEvent.click(screen.getByRole('button', { name: 'Save balance' }));

    expect(await screen.findByText(/at most two decimals/)).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('deletes a balance', async () => {
    const remove = vi.fn();
    server.use(
      http.delete(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, ({ params }) => {
        remove(params.asOf);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();

    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    await userEvent.click(within(rowAt(rows, 2)).getByRole('button', { name: /Delete balance/ }));
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith('2026-08-31');
    });
  });

  it('shows an empty state, not the whole balance as gain, without contributions', async () => {
    renderPage();

    expect(await screen.findByText(/No deposits or withdrawals yet/)).toBeInTheDocument();
    expect(screen.queryByText('Gain')).not.toBeInTheDocument();
  });

  it('shows contributions with the invested capital and gain', async () => {
    contributions = [
      { id: 'c2', date: '2026-08-20', direction: 'Withdrawal', amount: '50.00', note: null },
      { id: 'c1', date: '2026-08-01', direction: 'Deposit', amount: '250.00', note: 'start' },
    ];
    renderPage();

    const list = await within(
      await screen.findByRole('region', { name: 'Deposits and withdrawals' }),
    ).findByRole('list');
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(/Withdrawal.*−50.00 PLN/);
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent(
      /Deposit.*\+250.00 PLN.*start/,
    );
    expect((await screen.findByText('Invested')).parentElement).toHaveTextContent('200.00 PLN');
    expect(screen.getByText('Gain').parentElement).toHaveTextContent('+100.00 PLN (+50%)');
  });

  it('records a deposit typed with a decimal comma and updates invested without reload', async () => {
    const post = vi.fn();
    server.use(
      http.post(`${BASE}/api/investments/wallets/w1/contributions`, async ({ request }) => {
        const body = (await request.json()) as Omit<Contribution, 'id'>;
        post(body);
        const added = { ...body, id: 'c9' };
        contributions = [added, ...contributions];
        return HttpResponse.json(contribution(added), { status: 201 });
      }),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Amount (PLN)'), '150,5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(post).toHaveBeenCalledWith({
        clientRequestId: expect.any(String) as string,
        date: todayInWarsaw(),
        direction: 'Deposit',
        amount: '150.5',
        note: null,
      });
    });
    const section = screen.getByRole('region', { name: 'Deposits and withdrawals' });
    expect(await within(section).findByRole('listitem')).toHaveTextContent('+150.50 PLN');
    expect((await screen.findByText('Invested')).parentElement).toHaveTextContent('150.50 PLN');
  });

  it('sends a deposit again with the same id until it is saved, and a changed or new one with another', async () => {
    const ids: string[] = [];
    let answer: () => Response = () => HttpResponse.error();
    server.use(
      http.post(`${BASE}/api/investments/wallets/w1/contributions`, async ({ request }) => {
        ids.push(((await request.json()) as { clientRequestId: string }).clientRequestId);
        return answer();
      }),
    );
    renderPage();
    const save = async () => {
      const sent = ids.length;
      await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(ids).toHaveLength(sent + 1);
        expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
      });
    };
    const amount = await screen.findByLabelText('Amount (PLN)');

    await userEvent.type(amount, '150');
    await save();
    await save();
    await userEvent.type(amount, '0');
    await save();
    answer = () => HttpResponse.json({}, { status: 201 });
    await save();
    await waitFor(() => {
      expect(amount).toHaveValue('');
    });
    await userEvent.type(amount, '1500');
    await save();

    const [lost, repeated, changed, saved, next] = ids;
    expect(repeated).toBe(lost);
    expect(changed).not.toBe(lost);
    expect(saved).toBe(changed);
    expect(next).not.toBe(saved);
  });

  it('rejects a zero contribution before sending', async () => {
    const post = vi.fn();
    server.use(
      http.post(`${BASE}/api/investments/wallets/w1/contributions`, () => {
        post();
        return HttpResponse.json({});
      }),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Amount (PLN)'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/greater than zero/)).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('deletes a contribution and updates the totals', async () => {
    contributions = [
      { id: 'c1', date: '2026-08-01', direction: 'Deposit', amount: '250.00', note: null },
    ];
    server.use(
      http.delete(`${BASE}/api/investments/wallets/w1/contributions/:cid`, ({ params }) => {
        contributions = contributions.filter((c) => c.id !== params.cid);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: /Delete Deposit of/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );

    expect(await screen.findByText(/No deposits or withdrawals yet/)).toBeInTheDocument();
    expect(screen.queryByText('Invested')).not.toBeInTheDocument();
  });

  it('flags a balance older than the latest contribution', async () => {
    contributions = [
      { id: 'c1', date: '2026-09-02', direction: 'Deposit', amount: '100.00', note: null },
    ];
    renderPage();

    expect(await screen.findByText(/latest balance is older/)).toBeInTheDocument();
    expect(screen.getByText('Gain').parentElement).toHaveTextContent(
      'Update the balance to see the gain',
    );
  });

  it('hides the contribution form on an archived wallet but keeps the list and delete', async () => {
    wallet = { ...xtb, isArchived: true };
    contributions = [
      { id: 'c1', date: '2026-08-01', direction: 'Deposit', amount: '250.00', note: null },
    ];
    renderPage();

    expect(await screen.findByRole('button', { name: /Delete Deposit of/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Record a deposit or withdrawal' }),
    ).not.toBeInTheDocument();
  });

  it('steps back a page after deleting the last contribution on a later page', async () => {
    contributions = Array.from({ length: 21 }, (_, i) => ({
      id: `c${String(i + 1)}`,
      date: `2026-08-${String(i + 1).padStart(2, '0')}`,
      direction: 'Deposit',
      amount: '10.00',
      note: null,
    }));
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/contributions`, ({ request }) => {
        const query = new URL(request.url).searchParams;
        const page = Number(query.get('page'));
        const pageSize = Number(query.get('pageSize'));
        return HttpResponse.json({
          items: contributions.slice((page - 1) * pageSize, page * pageSize).map(contribution),
          totalCount: contributions.length,
          page,
          pageSize,
        });
      }),
      http.delete(`${BASE}/api/investments/wallets/w1/contributions/:cid`, ({ params }) => {
        contributions = contributions.filter((c) => c.id !== params.cid);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();

    const section = await screen.findByRole('region', { name: 'Deposits and withdrawals' });
    await userEvent.click(await within(section).findByRole('button', { name: 'Next' }));
    await userEvent.click(
      await within(section).findByRole('button', { name: /Delete Deposit of/ }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );

    await waitFor(() => {
      expect(within(section).getAllByRole('listitem')).toHaveLength(20);
    });
    expect(within(section).queryByText(/No deposits or withdrawals yet/)).not.toBeInTheDocument();
  });

  it('steps back a page after deleting the last balance on a later page', async () => {
    let balances = Array.from({ length: 21 }, (_, i) => {
      const first = history[0];
      if (!first) throw new Error('no history');
      return { ...first, asOf: `2026-07-${String(i + 1).padStart(2, '0')}` };
    });
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, ({ request }) => {
        const query = new URL(request.url).searchParams;
        const page = Number(query.get('page'));
        const pageSize = Number(query.get('pageSize'));
        return HttpResponse.json({
          items: balances.slice((page - 1) * pageSize, page * pageSize),
          totalCount: balances.length,
          page,
          pageSize,
        });
      }),
      http.delete(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, ({ params }) => {
        balances = balances.filter((b) => b.asOf !== params.asOf);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();

    const section = await screen.findByRole('region', { name: 'History' });
    await userEvent.click(await within(section).findByRole('button', { name: 'Next' }));
    await userEvent.click(await within(section).findByRole('button', { name: /Delete balance/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );

    await waitFor(() => {
      expect(within(section).getAllByRole('row')).toHaveLength(21);
    });
    expect(within(section).queryByText('No balances recorded yet.')).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'Wallet not found', 'Net worth', 'Back to net worth'],
    ['pl', /Nie (znaleziono|ma) /, 'Majątek netto', 'Wróć do majątku netto'],
  ])(
    'shows not-found for a missing or private wallet in %s, with a way back to net worth',
    async (lang, title, crumb, back) => {
      wallet = null;
      await i18next.changeLanguage(lang);
      try {
        renderPage();

        expect(await screen.findByText(title)).toBeInTheDocument();
        expect(
          within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
            name: crumb,
          }),
        ).toHaveAttribute('href', '/investments');
        expect(screen.getByRole('link', { name: back })).toHaveAttribute('href', '/investments');
      } finally {
        await act(() => i18next.changeLanguage('en'));
      }
    },
  );
});

describe('WalletDetailPage calendar buttons', () => {
  it.each([
    [
      'en',
      'Open calendar: Date, Record balance',
      'Open calendar: Date, Record a deposit or withdrawal',
    ],
    [
      'pl',
      'Otwórz kalendarz: Data, Zapisz saldo',
      'Otwórz kalendarz: Data, Zapisz wpłatę lub wypłatę',
    ],
  ])('tells the two date fields apart (%s)', async (language, balance, contributed) => {
    await i18next.changeLanguage(language);
    try {
      renderPage();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: balance })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: contributed })).toBeInTheDocument();
      });
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });
});

describe('WalletDetailPage archived', () => {
  const archived: Wallet = { ...xtb, isArchived: true };
  const saveButton = () => screen.getByRole('button', { name: 'Save balance' });

  function chooseDate(date: string) {
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
  }

  function serveSave(put: (asOf: string) => void, status = 200) {
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, ({ params }) => {
        put(String(params.asOf));
        return status === 200
          ? HttpResponse.json({ asOf: params.asOf, amount: '1.00', note: null, created: false })
          : new HttpResponse(null, { status });
      }),
    );
  }

  it('explains what can still be changed', async () => {
    wallet = archived;
    renderPage();

    expect(
      await screen.findByText(
        /You can still change its name, institution and kind, change who sees it, and correct or delete saved balances, deposits and withdrawals/,
      ),
    ).toBeInTheDocument();
  });

  it('does not promise a visibility change to someone who may not make it', async () => {
    wallet = { ...archived, canChangeVisibility: false };
    renderPage();

    expect(
      await screen.findByText(/You can still change its name, institution and kind, and correct/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/who sees it/)).not.toBeInTheDocument();
  });

  it('corrects a date that already has a balance', async () => {
    wallet = archived;
    const put = vi.fn();
    serveSave(put);
    renderPage();

    expect(await screen.findByText(/This date has a balance/)).toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('1 Sep 2026');
    await userEvent.type(screen.getByLabelText('Balance (PLN)'), '1');
    await userEvent.click(saveButton());

    expect(await screen.findByText('Balance saved.')).toBeInTheDocument();
    expect(put).toHaveBeenCalledExactlyOnceWith('2026-09-01');
  });

  it('does not offer to save a date without a balance, today included', async () => {
    wallet = archived;
    renderPage();
    await screen.findByText(/This date has a balance/);

    chooseDate(todayInWarsaw());

    expect(await screen.findByText(/No balance is saved for this date/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('offers to try again when the saved balances cannot be checked', async () => {
    wallet = archived;
    server.use(
      http.get(
        `${BASE}/api/investments/wallets/w1/snapshots`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderPage();

    expect(
      await screen.findByText("Couldn't check the saved balances for this date."),
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('has no balance form when there is nothing to correct', async () => {
    wallet = { ...archived, latestBalance: null, latestAsOf: null };
    renderPage();

    await screen.findByText(/This wallet is archived/);
    expect(screen.queryByRole('heading', { name: 'Record balance' })).not.toBeInTheDocument();
  });

  /** The server refuses because someone archived the wallet while this page was open. */
  function archivedMeanwhile(changes: Partial<Wallet> = {}) {
    const refuse = () => {
      wallet = { ...archived, ...changes };
      return new HttpResponse(null, { status: 422 });
    };
    server.use(
      http.put(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, refuse),
      http.post(`${BASE}/api/investments/wallets/w1/contributions`, refuse),
    );
  }

  it('keeps the reason and what was typed when the wallet was archived in the meantime', async () => {
    archivedMeanwhile();
    renderPage();

    await userEvent.type(await screen.findByLabelText('Balance (PLN)'), '5');
    await userEvent.type(
      screen.getByLabelText('Note (optional)', { selector: '#balance-note' }),
      'payday',
    );
    await userEvent.click(saveButton());

    expect(await screen.findByText(/No balance is saved for this date/)).toBeInTheDocument();
    // Once, on the page: not in a toast that goes away as well.
    const message = screen.getByText(/Nothing was saved. The server refused this balance/);
    expect(message).not.toHaveTextContent('Try again');
    expect(screen.getByLabelText('Balance (PLN)')).toHaveValue('5');
    expect(screen.getByDisplayValue('payday')).toBeInTheDocument();
    expect(screen.getByLabelText('Date', { selector: '#balance-date' })).toHaveValue(
      formatDate(todayInWarsaw(), 'en'),
    );
  });

  it('keeps the reason when there is nothing left to correct', async () => {
    archivedMeanwhile({ latestBalance: null, latestAsOf: null });
    // Toasts are portalled outside the page's container: the reason has to be on the page.
    const { container } = renderPage();

    await userEvent.type(await screen.findByLabelText('Balance (PLN)'), '5');
    await userEvent.click(saveButton());

    expect(
      await within(container).findByText(/Nothing was saved. The server refused this balance/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Record balance' })).not.toBeInTheDocument();
  });

  it('keeps the reason a deposit was not saved after its form is gone', async () => {
    archivedMeanwhile();
    const { container } = renderPage();

    await userEvent.type(await screen.findByLabelText('Amount (PLN)'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByText(/This wallet is archived: it/);
    expect(
      within(container).getByText(/Nothing was saved. The server refused this entry/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Amount (PLN)')).not.toBeInTheDocument();
  });

  it('shows a refusal once while the wallet is still active', async () => {
    server.use(
      http.post(
        `${BASE}/api/investments/wallets/w1/contributions`,
        () => new HttpResponse(null, { status: 422 }),
      ),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Amount (PLN)'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findAllByText(/The server refused this entry/)).toHaveLength(1);
  });

  it('drops the refusal and goes back to today after a restore', async () => {
    wallet = archived;
    server.use(
      http.put(
        `${BASE}/api/investments/wallets/w1/snapshots/:asOf`,
        () => new HttpResponse(null, { status: 422 }),
      ),
      http.post(`${BASE}/api/investments/wallets/w1/restore`, () => {
        wallet = xtb;
        return HttpResponse.json(wallet);
      }),
    );
    renderPage();
    await screen.findByText(/This date has a balance/);
    await userEvent.type(screen.getByLabelText('Balance (PLN)'), '5');
    await userEvent.click(saveButton());
    await screen.findByText(/The server refused this balance/);
    await userEvent.clear(screen.getByLabelText('Balance (PLN)'));

    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));

    expect(await screen.findByText(/Recording a date that already has/)).toBeInTheDocument();
    expect(screen.queryByText(/The server refused this balance/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Date', { selector: '#balance-date' })).toHaveValue(
      formatDate(todayInWarsaw(), 'en'),
    );
  });

  /** A save the test answers, with a failure, once it has done something else. */
  function heldSave(method: 'put' | 'post', path: string) {
    let answer: (() => void) | undefined;
    server.use(
      http[method](`${BASE}/api/investments/wallets/w1/${path}`, async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return new HttpResponse(null, { status: 500 });
      }),
    );
    return async () => {
      await waitFor(() => {
        expect(answer).toBeDefined();
      });
      answer?.();
    };
  }

  function serveArchiveAndRestore() {
    server.use(
      http.post(`${BASE}/api/investments/wallets/w1/archive`, () => {
        wallet = archived;
        return HttpResponse.json(wallet);
      }),
      http.post(`${BASE}/api/investments/wallets/w1/restore`, () => {
        wallet = xtb;
        return HttpResponse.json(wallet);
      }),
    );
  }

  it('reports a balance save that fails after a restore', async () => {
    wallet = archived;
    serveArchiveAndRestore();
    const fail = heldSave('put', 'snapshots/:asOf');
    renderPage();
    await screen.findByText(/This date has a balance/);
    await userEvent.type(screen.getByLabelText('Balance (PLN)'), '5');
    await userEvent.click(saveButton());

    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await screen.findByText(/Recording a date that already has/);
    await fail();

    expect(await screen.findByText("Couldn't save the balance. Try again.")).toBeInTheDocument();
  });

  it('reports a deposit that fails after an archive and a restore', async () => {
    serveArchiveAndRestore();
    const fail = heldSave('post', 'contributions');
    renderPage();
    await userEvent.type(await screen.findByLabelText('Amount (PLN)'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive' }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));
    await screen.findByRole('heading', { name: 'Record a deposit or withdrawal' });
    await fail();

    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
  });

  it('archives and restores while the refresh hangs', async () => {
    serveArchiveAndRestore();
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1`, () => new Promise<never>(() => undefined)),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive' }),
    );

    const restore = await screen.findByRole('button', { name: 'Restore' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(restore);
    expect(await screen.findByRole('button', { name: 'Archive' })).toBeEnabled();
  });

  it('keeps a picked date through a restore', async () => {
    wallet = archived;
    serveArchiveAndRestore();
    renderPage();
    await screen.findByText(/This date has a balance/);
    chooseDate('2026-08-31');

    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await screen.findByText(/Recording a date that already has/);
    expect(screen.getByLabelText('Date', { selector: '#balance-date' })).toHaveValue('2026-08-31');
  });

  it('keeps Save on while a checked date is being checked again', async () => {
    wallet = archived;
    renderPage();
    await screen.findByText(/This date has a balance/);
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );

    act(() => {
      void client.refetchQueries();
    });

    await waitFor(() => {
      expect(client.isFetching()).toBeGreaterThan(0);
    });
    expect(screen.getByText(/This date has a balance/)).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it('stops offering Save when the check of a shown balance fails, until it works again', async () => {
    wallet = archived;
    // As in the app: a failed background refetch keeps the old data and reads as a success.
    client = new QueryClient({
      queryCache: new QueryCache({
        onError: (_error, query) => {
          if (query.state.data !== undefined) query.setState({ status: 'success', error: null });
        },
      }),
      defaultOptions: { queries: { retry: false } },
    });
    renderPage();
    await screen.findByText(/This date has a balance/);
    let failing = true;
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () =>
        failing
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ items: history, totalCount: 2, page: 1, pageSize: 2 }),
      ),
    );

    await act(() => client.refetchQueries());

    const alert = await screen.findByText("Couldn't check the saved balances for this date.");
    expect(saveButton()).toBeDisabled();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/This date has a balance/)).toBeInTheDocument();
    expect(alert).not.toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
    expect(screen.getByLabelText('Balance (PLN)')).toHaveAttribute('aria-invalid', 'false');
  });

  it('warns that a deleted balance cannot be recorded again', async () => {
    wallet = archived;
    renderPage();

    const rows = within(await screen.findByRole('table')).getAllByRole('row');
    await userEvent.click(within(rowAt(rows, 1)).getByRole('button', { name: /Delete balance/ }));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      "you can't record a balance for this date again unless you restore it",
    );
  });

  it('asks before archiving and keeps focus on the button, which then restores in one click', async () => {
    const restore = vi.fn();
    server.use(
      http.post(`${BASE}/api/investments/wallets/w1/archive`, () => {
        wallet = archived;
        return HttpResponse.json(wallet);
      }),
      http.post(`${BASE}/api/investments/wallets/w1/restore`, () => {
        restore();
        wallet = xtb;
        return HttpResponse.json(wallet);
      }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Archive XTB main?' })).getByRole('button', {
        name: 'Archive',
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Restore' })).toHaveFocus();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));

    expect(await screen.findByText('Wallet restored.')).toBeInTheDocument();
    expect(restore).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says so when restoring fails', async () => {
    wallet = archived;
    server.use(
      http.post(
        `${BASE}/api/investments/wallets/w1/restore`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));

    expect(await screen.findByText("Couldn't restore the wallet. Try again.")).toBeInTheDocument();
  });

  it('explains the archived wallet in Polish', async () => {
    wallet = archived;
    await i18next.changeLanguage('pl');
    try {
      renderPage();

      expect(
        await screen.findByText(/Ten portfel jest zarchiwizowany: od dnia/),
      ).toBeInTheDocument();
      expect(await screen.findByText(/Ta data ma saldo/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Data', { selector: '#balance-date' }), {
        target: { value: todayInWarsaw() },
      });
      expect(await screen.findByText(/Dla tej daty nie ma zapisanego salda/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Zapisz saldo' })).toBeDisabled();
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });
});

describe('WalletDetailPage correcting entries', () => {
  const entry: Contribution = {
    id: 'c1',
    date: '2026-08-20',
    direction: 'Deposit',
    amount: '500.00',
    note: 'top-up',
  };
  let balancePuts: { asOf: string; body: unknown }[];
  let contributionPuts: unknown[];
  let contributionAnswer: number;

  beforeEach(() => {
    contributions = [entry];
    balancePuts = [];
    contributionPuts = [];
    contributionAnswer = 200;
    server.use(
      http.put(
        `${BASE}/api/investments/wallets/w1/snapshots/:asOf`,
        async ({ params, request }) => {
          balancePuts.push({ asOf: String(params.asOf), body: await request.json() });
          return HttpResponse.json({
            asOf: params.asOf,
            amount: '1.00',
            note: null,
            created: false,
          });
        },
      ),
      http.put(`${BASE}/api/investments/wallets/w1/contributions/c1`, async ({ request }) => {
        contributionPuts.push(await request.json());
        return contributionAnswer === 200
          ? HttpResponse.json(contribution(entry))
          : new HttpResponse(null, { status: contributionAnswer });
      }),
    );
  });

  async function open(name: RegExp) {
    await userEvent.click(await screen.findByRole('button', { name }));
    return within(await screen.findByRole('dialog'));
  }

  /** The edit button of the newest balance. */
  async function newestBalance() {
    const [first] = await screen.findAllByRole('button', { name: /Edit balance for/ });
    if (!first) throw new Error('no balance to edit');
    return first;
  }

  async function openNewestBalance() {
    await userEvent.click(await newestBalance());
    return within(await screen.findByRole('dialog'));
  }

  async function closed() {
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  }

  it('edits a balance from the history with its amount and note filled in', async () => {
    renderPage();
    const trigger = await newestBalance();
    await userEvent.click(trigger);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByLabelText('Balance (PLN)')).toHaveValue('300.00');
    expect(dialog.getByLabelText('Note (optional)')).toHaveValue('dip');

    await userEvent.clear(dialog.getByLabelText('Balance (PLN)'));
    await userEvent.type(dialog.getByLabelText('Balance (PLN)'), '320,5');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await closed();
    // The note goes with every save: an upsert of a balance deleted meanwhile must not lose it.
    expect(balancePuts).toEqual([{ asOf: '2026-09-01', body: { amount: '320.5', note: 'dip' } }]);
    expect(await screen.findByText('Balance saved.')).toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it.each([
    ['balance', /Edit balance for/],
    ['deposit', /Edit Deposit of/],
  ])('asks before Cancel discards a changed %s, and not an untouched one', async (_, name) => {
    renderPage();
    const trigger = async () => {
      const [first] = await screen.findAllByRole('button', { name });
      if (!first) throw new Error('nothing to edit');
      return first;
    };
    await userEvent.click(await trigger());
    const untouched = within(await screen.findByRole('dialog'));
    await userEvent.click(untouched.getByRole('button', { name: 'Cancel' }));
    await closed();

    await userEvent.click(await trigger());
    const dialog = within(await screen.findByRole('dialog'));
    const note = dialog.getByLabelText('Note (optional)');
    await userEvent.clear(note);
    await userEvent.type(note, 'mine');
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(note).toHaveValue('mine');
  });

  it('clears an emptied note of a balance', async () => {
    renderPage();
    const dialog = await openNewestBalance();

    await userEvent.clear(dialog.getByLabelText('Note (optional)'));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await closed();
    expect(balancePuts).toEqual([{ asOf: '2026-09-01', body: { amount: '300.00', note: '' } }]);
  });

  it('fills in and sends amounts the Polish way', async () => {
    await act(() => i18next.changeLanguage('pl'));
    try {
      renderPage();
      const [edit] = await screen.findAllByRole('button', { name: /Edytuj saldo z / });
      if (!edit) throw new Error('no balance to edit');
      await userEvent.click(edit);
      const dialog = within(await screen.findByRole('dialog'));
      expect(dialog.getByLabelText('Saldo (PLN)')).toHaveValue('300,00');

      await userEvent.click(dialog.getByRole('button', { name: 'Zapisz' }));

      await closed();
      expect(balancePuts).toEqual([
        { asOf: '2026-09-01', body: { amount: '300.00', note: 'dip' } },
      ]);
      expect(screen.getByRole('button', { name: /Edytuj: Wpłata z / })).toBeInTheDocument();
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });

  it('keeps the balance form open with its error when the save fails', async () => {
    server.use(
      http.put(
        `${BASE}/api/investments/wallets/w1/snapshots/:asOf`,
        () => new HttpResponse(null, { status: 422 }),
      ),
    );
    renderPage();
    const dialog = await openNewestBalance();

    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await dialog.findByText(/The server refused this balance/)).toBeInTheDocument();
    expect(dialog.getByLabelText('Balance (PLN)')).toHaveValue('300.00');
  });

  it('edits date, direction, amount and note of a deposit, also in an archived wallet', async () => {
    wallet = { ...xtb, isArchived: true };
    renderPage();
    const dialog = await open(/Edit Deposit of/);
    expect(dialog.getByLabelText('Date')).toHaveValue('20 Aug 2026');
    expect(dialog.getByLabelText('Type')).toHaveValue('Deposit');
    expect(dialog.getByLabelText('Amount (PLN)')).toHaveValue('500.00');
    expect(dialog.getByLabelText('Note (optional)')).toHaveValue('top-up');

    fireEvent.change(dialog.getByLabelText('Date'), { target: { value: '2026-08-10' } });
    await userEvent.selectOptions(dialog.getByLabelText('Type'), 'Withdrawal');
    await userEvent.clear(dialog.getByLabelText('Amount (PLN)'));
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '75');
    await userEvent.clear(dialog.getByLabelText('Note (optional)'));
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await closed();
    expect(contributionPuts).toEqual([
      { date: '2026-08-10', direction: 'Withdrawal', amount: '75', note: '', version: 7 },
    ]);
  });

  it('refuses a zero deposit before sending it', async () => {
    renderPage();
    const dialog = await open(/Edit Deposit of/);

    await userEvent.clear(dialog.getByLabelText('Amount (PLN)'));
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '0');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await dialog.findByText(/greater than zero/)).toBeInTheDocument();
    expect(contributionPuts).toEqual([]);
  });

  it('keeps what was typed, and does not save again, after a deposit changed elsewhere', async () => {
    contributionAnswer = 409;
    renderPage();
    const dialog = await open(/Edit Deposit of/);
    await userEvent.clear(dialog.getByLabelText('Amount (PLN)'));
    await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '75');

    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await dialog.findByText(/This entry changed after you opened it/)).toBeInTheDocument();
    expect(dialog.getByLabelText('Amount (PLN)')).toHaveValue('75');
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('says that nothing was saved when the deposit is gone', async () => {
    contributionAnswer = 404;
    renderPage();
    const dialog = await open(/Edit Deposit of/);

    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await dialog.findByText(/This entry is no longer there/)).toBeInTheDocument();
  });

  describe('while the refetch hangs', () => {
    /** From the first save on, nothing that was asked for again ever answers. */
    function hangAfterSave(status: number) {
      let saved = false;
      const hang = async () => {
        if (saved) await delay('infinite');
      };
      const refuse = () => new HttpResponse(null, { status });
      server.use(
        http.get(`${BASE}/api/investments/wallets/w1`, async () => {
          await hang();
          return HttpResponse.json(wallet);
        }),
        http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => {
          await hang();
          return HttpResponse.json({ items: history, totalCount: 2, page: 1, pageSize: 20 });
        }),
        http.get(`${BASE}/api/investments/wallets/w1/contributions`, async () => {
          await hang();
          return HttpResponse.json({
            items: [contribution(entry)],
            totalCount: 1,
            page: 1,
            pageSize: 20,
          });
        }),
        http.put(`${BASE}/api/investments/wallets/w1/snapshots/:asOf`, async ({ request }) => {
          const body = (await request.json()) as { amount: string; note: string };
          balancePuts.push({ asOf: '2026-09-01', body });
          saved = true;
          return status === 200
            ? HttpResponse.json({ asOf: '2026-09-01', ...body, amount: '320.00', created: false })
            : refuse();
        }),
        http.put(`${BASE}/api/investments/wallets/w1/contributions/c1`, async ({ request }) => {
          const body = (await request.json()) as { version: number; amount: string };
          contributionPuts.push(body);
          saved = true;
          return status === 200
            ? HttpResponse.json({
                ...contribution(entry),
                amount: '75.00',
                version: body.version + 1,
              })
            : refuse();
        }),
      );
    }

    it('closes the balance form on an accepted save and opens it again with what was saved', async () => {
      hangAfterSave(200);
      renderPage();
      const dialog = await openNewestBalance();
      await userEvent.clear(dialog.getByLabelText('Balance (PLN)'));
      await userEvent.type(dialog.getByLabelText('Balance (PLN)'), '320');
      await userEvent.clear(dialog.getByLabelText('Note (optional)'));
      await userEvent.type(dialog.getByLabelText('Note (optional)'), 'fixed');

      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

      await closed();
      expect(await screen.findByText('Balance saved.')).toBeInTheDocument();
      const again = await openNewestBalance();
      expect(again.getByLabelText('Balance (PLN)')).toHaveValue('320.00');
      expect(again.getByLabelText('Note (optional)')).toHaveValue('fixed');
    });

    it('closes the deposit form on an accepted save, and the next save uses its new version', async () => {
      hangAfterSave(200);
      renderPage();
      const dialog = await open(/Edit Deposit of/);
      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
      await closed();

      const again = await open(/Edit Deposit of/);
      expect(again.getByLabelText('Amount (PLN)')).toHaveValue('75.00');
      await userEvent.click(again.getByRole('button', { name: 'Save' }));

      await closed();
      expect(contributionPuts).toMatchObject([{ version: 7 }, { version: 8 }]);
    });

    it('says at once that a balance was refused, and can be closed', async () => {
      hangAfterSave(422);
      renderPage();
      const dialog = await openNewestBalance();

      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

      expect(await dialog.findByText(/The server refused this balance/)).toBeInTheDocument();
      await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
      await closed();
    });

    it('says at once that a deposit was refused, and can be closed', async () => {
      hangAfterSave(409);
      renderPage();
      const dialog = await open(/Edit Deposit of/);

      await userEvent.click(dialog.getByRole('button', { name: 'Save' }));

      expect(await dialog.findByText(/This entry changed after you opened it/)).toBeInTheDocument();
      await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
      await closed();
    });
  });
});

describe('WalletDetailPage moving between wallets', () => {
  const other: Wallet = { ...xtb, id: 'w2', name: 'Saxo' };

  beforeEach(() => {
    contributions = [
      { id: 'c1', date: '2026-08-20', direction: 'Deposit', amount: '500.00', note: null },
    ];
    server.use(
      http.get(`${BASE}/api/investments/wallets/w2`, () => HttpResponse.json(other)),
      http.get(`${BASE}/api/investments/wallets/w2/snapshots`, () =>
        HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 20 }),
      ),
      http.get(`${BASE}/api/investments/wallets/w2/contributions`, () =>
        HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 20 }),
      ),
    );
  });

  it.each([
    ['balance', /Edit balance for/],
    ['deposit', /Edit Deposit of/],
  ])('leaves an open %s edit behind with its wallet', async (_, edit) => {
    const Wrapper = createWrapper(client);
    render(
      <Wrapper>
        <HouseholdStateContext value={{ ...household }}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/investments/wallets/w2']}>
              <Link to="/investments/wallets/w1">First wallet</Link>
              <Link to="/investments/wallets/w2">Other wallet</Link>
              <Routes>
                <Route path="/investments/wallets/:id" element={<WalletDetailPage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </HouseholdStateContext>
      </Wrapper>,
    );
    // The other wallet is read first, so that going back to it replaces nothing on the page.
    await screen.findByRole('heading', { level: 1, name: 'Saxo' });
    await screen.findByText('No balances recorded yet.');
    await userEvent.click(screen.getByText('First wallet'));
    const [button] = await screen.findAllByRole('button', { name: edit });
    if (!button) throw new Error('nothing to edit');
    await userEvent.click(button);
    await screen.findByRole('dialog');

    // As the browser's history does: the modal dialog does not stop it.
    fireEvent.click(screen.getByText('Other wallet'));

    await screen.findByRole('heading', { level: 1, name: 'Saxo', hidden: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
