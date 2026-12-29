import { LeaveGuard } from '@shared/components/layout/LeaveGuard';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { onlineManager, QueryCache, QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { delay, http, HttpResponse } from 'msw';
import {
  createMemoryRouter,
  Link,
  MemoryRouter,
  Outlet,
  Route,
  RouterProvider,
  Routes,
} from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { investmentsQueryKeys } from '../api/queryKeys';
import { investmentsModule } from '../index';
import { todayInWarsaw } from '../lib/dates';

import CheckInPage from './CheckInPage';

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
  name: 'XTB IKE',
  institution: 'XTB',
  kind: 'IKE',
  currency: 'PLN',
  visibility: 'Shared',
  ownerPersonId: 'me',
  ownerName: 'Alex',
  isArchived: false,
  version: 1,
  createdAt: '2026-01-01T10:00:00Z',
  canChangeVisibility: true,
  canDelete: false,
  latestBalance: '1000.00',
  latestAsOf: '2026-09-30',
  latestBalancePln: '1000.00',
  previousBalance: null,
  changeSincePrevious: null,
  rate: null,
  rateMissing: false,
};
const saxo: Wallet = {
  ...xtb,
  id: 'w2',
  name: 'Saxo',
  currency: 'EUR',
  latestBalance: null,
  latestAsOf: null,
};
const closed: Wallet = { ...xtb, id: 'w3', name: 'Closed deposit', isArchived: true };

let client: QueryClient;

function renderPage() {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={['/investments/check-in']}>
            <Routes>
              <Route path="/investments/check-in" element={<CheckInPage />} />
              <Route path="/investments" element={<p>Dashboard</p>} />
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
  server.use(
    http.get(`${BASE}/api/investments/wallets`, () =>
      HttpResponse.json({ items: [xtb, saxo, closed], totalCount: 3, page: 1, pageSize: 100 }),
    ),
    // No history, unless a test serves one.
    http.get(`${BASE}/api/investments/wallets/:id/snapshots`, () =>
      HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 2 }),
    ),
  );
});

describe('CheckInPage', () => {
  it('lists active wallets only, with their last balance', async () => {
    renderPage();

    expect(await screen.findByLabelText('XTB IKE')).toBeInTheDocument();
    expect(screen.getByLabelText('Saxo')).toBeInTheDocument();
    expect(screen.queryByLabelText('Closed deposit')).not.toBeInTheDocument();
    expect(screen.getByText(/Last: 1.000.00 PLN on/)).toBeInTheDocument();
    expect(screen.getByText('No balance yet')).toBeInTheDocument();
  });

  it('shows the change per row and counts filled rows on the Save button', async () => {
    renderPage();

    const xtbInput = await screen.findByLabelText('XTB IKE');
    expect(screen.getByRole('button', { name: 'Save balances' })).toBeDisabled();
    await userEvent.type(xtbInput, '1250,5');

    expect(screen.getByText(/\+250.50 PLN/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeEnabled();
    await userEvent.type(screen.getByLabelText('Saxo'), '10');
    expect(screen.getByRole('button', { name: 'Save 2 balances' })).toBeEnabled();
  });

  it('keeps the spaces of a typed amount, so wrong grouping is never closed up', async () => {
    renderPage();
    const input = await screen.findByLabelText('XTB IKE');

    await userEvent.type(input, '12 34');
    expect(input).toHaveValue('12 34');
    expect(screen.getByText('Not a valid amount')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();

    await userEvent.clear(input);
    await userEvent.type(input, '1 250,50');
    expect(screen.getByText(/\+250.50 PLN/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeEnabled();
  });

  it.each([
    ['1.234', /Not clear which amount this is/],
    ['10000000000', /The amount is too large/],
    ['100 EUR', /This amount is in another currency. Enter it in PLN/],
  ])('says in the row what is wrong with %s', async (text, message) => {
    renderPage();

    await userEvent.type(await screen.findByLabelText('XTB IKE'), text);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  });

  it('blocks saving while a row is invalid', async () => {
    renderPage();

    await userEvent.type(await screen.findByLabelText('XTB IKE'), '12.3456');

    expect(screen.getByText('Not a valid amount')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled();
  });

  it('sends filled rows only, for one date, then returns to the dashboard', async () => {
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/investments/snapshots`, async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({ asOf: todayInWarsaw(), saved: 1, created: 1 });
      }),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('Saxo'), '99.9');
    await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith({
      asOf: todayInWarsaw(),
      entries: [{ walletId: 'w2', amount: '99.9', note: null }],
    });
  });

  it('asks before leaving with a typed balance, and not after it was saved', async () => {
    server.use(
      http.put(`${BASE}/api/investments/snapshots`, () =>
        HttpResponse.json({ asOf: todayInWarsaw(), saved: 1, created: 1 }),
      ),
    );
    // Only a data router can hold back a navigation.
    const router = createMemoryRouter(
      [
        {
          element: (
            <>
              <LeaveGuard />
              <Link to="/elsewhere">Elsewhere</Link>
              <Outlet />
            </>
          ),
          children: [
            { path: '/investments/check-in', element: <CheckInPage /> },
            { path: '/investments', element: <p>Dashboard</p> },
            { path: '/elsewhere', element: <p>Elsewhere page</p> },
          ],
        },
      ],
      { initialEntries: ['/investments/check-in'] },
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

    const saxoInput = await screen.findByLabelText('Saxo');
    await userEvent.type(saxoInput, '99.9');
    await userEvent.click(screen.getByRole('link', { name: 'Elsewhere' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep editing' }));
    expect(saxoInput).toHaveValue('99.9');

    await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));
    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('takes the last balance pasted back with its currency', async () => {
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/investments/snapshots`, async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({ asOf: todayInWarsaw(), saved: 1, created: 1 });
      }),
    );
    renderPage();
    const input = await screen.findByLabelText('XTB IKE');
    const shown = /1.000\.00\sPLN/.exec(screen.getByText(/Last:/).textContent)?.[0] ?? '';

    await userEvent.click(input);
    await userEvent.paste(shown);
    await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith({
      asOf: todayInWarsaw(),
      entries: [{ walletId: 'w1', amount: '1000.00', note: null }],
    });
  });

  const snapshots = [
    { asOf: '2026-09-15', amount: '900.00', note: 'bonus' },
    { asOf: '2026-08-31', amount: '800.00', note: null },
  ];

  function serveHistory(put: (body: unknown) => void) {
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, ({ request }) => {
        const to = new URL(request.url).searchParams.get('to') ?? '';
        const items = snapshots.filter((s) => s.asOf <= to).slice(0, 2);
        return HttpResponse.json({ items, totalCount: items.length, page: 1, pageSize: 2 });
      }),
      http.put(`${BASE}/api/investments/snapshots`, async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({ asOf: '2026-09-15', saved: 1, created: 0 });
      }),
    );
  }

  async function chooseDate(date: string) {
    const input = await screen.findByLabelText('XTB IKE');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
    return input;
  }

  it('shows the balance being replaced and compares with the one before the date', async () => {
    const put = vi.fn();
    serveHistory(put);
    renderPage();

    const input = await chooseDate('2026-09-15');

    expect(await screen.findByText(/This replaces 900.00 PLN/)).toBeInTheDocument();
    expect(screen.getByText(/Last: 800.00 PLN on/)).toBeInTheDocument();
    await userEvent.type(input, '850');
    expect(screen.getByText(/\+50.00 PLN/)).toBeInTheDocument();
    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('bonus');
    await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith({
      asOf: '2026-09-15',
      entries: [{ walletId: 'w1', amount: '850', note: null }],
    });
  });

  it('sends an emptied note as an empty string, so it is cleared', async () => {
    const put = vi.fn();
    serveHistory(put);
    renderPage();

    const input = await chooseDate('2026-09-15');
    await screen.findByText(/This replaces/);
    await userEvent.type(input, '850');
    await userEvent.clear(screen.getByLabelText('Note for XTB IKE'));
    await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith({
      asOf: '2026-09-15',
      entries: [{ walletId: 'w1', amount: '850', note: '' }],
    });
  });

  it('keeps Save disabled while the balances of the date are loading', async () => {
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => delay('infinite')),
    );
    renderPage();

    await userEvent.type(await chooseDate('2026-09-15'), '850');

    expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeDisabled();
  });

  it('offers a retry when those balances fail to load, keeping what was typed', async () => {
    let fail = true;
    serveHistory(vi.fn());
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () =>
        fail
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ items: snapshots, totalCount: 2, page: 1, pageSize: 2 }),
      ),
    );
    renderPage();

    const input = await chooseDate('2026-09-15');
    await userEvent.type(input, '850');
    expect(await screen.findByText(/Couldn't check the saved balances of XTB IKE/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeDisabled();

    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/This replaces 900.00 PLN/)).toBeInTheDocument();
    expect(input).toHaveValue('850');
    expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeEnabled();
  });

  it.each([
    ['are loading', () => delay('infinite')],
    ['failed to load', () => new HttpResponse(null, { status: 500 })],
  ])(
    'takes no note while the balances of the date %s, then shows the saved one',
    async (state, answer) => {
      const put = vi.fn();
      serveHistory(put);
      let isReady = false;
      server.use(
        http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () =>
          isReady
            ? HttpResponse.json({ items: snapshots, totalCount: 2, page: 1, pageSize: 2 })
            : answer(),
        ),
      );
      renderPage();
      await userEvent.type(await chooseDate('2026-09-15'), '850');
      if (state === 'failed to load') await screen.findByRole('button', { name: 'Try again' });
      const note = screen.getByLabelText('Note for XTB IKE');

      await userEvent.type(note, 'fee');
      expect(note).toHaveValue('');
      expect(note).toHaveAttribute('readonly');

      isReady = true;
      await client.cancelQueries();
      await client.refetchQueries();
      await waitFor(() => {
        expect(note).toHaveValue('bonus');
      });
      await userEvent.type(note, ' and fee');
      await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));
      await waitFor(() => {
        expect(put).toHaveBeenCalledWith({
          asOf: '2026-09-15',
          entries: [{ walletId: 'w1', amount: '850', note: 'bonus and fee' }],
        });
      });
    },
  );

  it('takes no note on balances kept from an earlier visit until they are read again', async () => {
    serveHistory(vi.fn());
    const url = `${BASE}/api/investments/wallets/w1/snapshots`;
    const none = { items: [], totalCount: 0, page: 1, pageSize: 2 };
    server.use(http.get(url, () => HttpResponse.json(none)));
    const { unmount } = renderPage();
    await userEvent.type(await chooseDate('2026-09-15'), '850');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeEnabled();
    });
    unmount();

    // A partner saves a balance with a note before the next visit.
    const answer = Promise.withResolvers<undefined>();
    server.use(
      http.get(url, async () => {
        await answer.promise;
        return HttpResponse.json({ items: snapshots, totalCount: 2, page: 1, pageSize: 2 });
      }),
    );
    renderPage();
    await userEvent.type(await chooseDate('2026-09-15'), '850');
    const note = screen.getByLabelText('Note for XTB IKE');
    await userEvent.type(note, 'fee');
    answer.resolve(undefined);

    await waitFor(() => {
      expect(note).toHaveValue('bonus');
    });
  });

  it('says in the note field that it is loading', async () => {
    let fail = false;
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () =>
        fail ? new HttpResponse(null, { status: 500 }) : delay('infinite'),
      ),
    );
    renderPage();
    await userEvent.type(await chooseDate('2026-09-15'), '850');
    const note = screen.getByLabelText('Note for XTB IKE');
    expect(note).toHaveAttribute('placeholder', 'Loading…');

    // The row says what went wrong then.
    fail = true;
    await client.cancelQueries();
    await client.refetchQueries();
    await screen.findByRole('button', { name: 'Try again' });
    expect(note).toHaveAttribute('placeholder', 'Note (optional)');
  });

  it('takes a note at once for a wallet that needs no loading', async () => {
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => delay('infinite')),
    );
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');

    await userEvent.type(screen.getByLabelText('Note for XTB IKE'), 'fee');

    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('fee');
  });

  it('keeps a typed note open for more text while the wallets are read again', async () => {
    serveHistory(vi.fn());
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');
    const note = screen.getByLabelText('Note for XTB IKE');
    await userEvent.type(note, 'fee');
    server.use(
      http.get(`${BASE}/api/investments/wallets`, async () => delay('infinite')),
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => delay('infinite')),
    );

    void client.refetchQueries();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeDisabled();
    });
    await userEvent.type(note, ' paid');

    expect(note).toHaveValue('fee paid');
  });

  it('does not wait for history when the latest balance is before the date', async () => {
    const get = vi.fn();
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () => {
        get();
        return new HttpResponse(null, { status: 500 });
      }),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');

    expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeEnabled();
    expect(get).not.toHaveBeenCalled();
  });

  it('checks the history when the wallet list is old after a failed refetch', async () => {
    server.use(
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => delay('infinite')),
    );
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');

    server.use(
      http.get(`${BASE}/api/investments/wallets`, () => new HttpResponse(null, { status: 500 })),
    );
    await act(() => client.refetchQueries());

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save 1 balance' })).toBeDisabled();
    });
    expect(screen.getByLabelText('XTB IKE')).toHaveValue('850');
  });

  it('refetches a cached wallet list on open and waits for it before saving', async () => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
    client.setQueryData(investmentsQueryKeys.wallets('alex', 'h1'), [xtb]);
    // Someone else recorded today's balance after the list was cached.
    const recorded = { ...xtb, latestBalance: '1100.00', latestAsOf: todayInWarsaw() };
    const answer = Promise.withResolvers<undefined>();
    server.use(
      http.get(`${BASE}/api/investments/wallets`, async () => {
        await answer.promise;
        return HttpResponse.json({ items: [recorded], totalCount: 1, page: 1, pageSize: 100 });
      }),
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, async () => {
        await answer.promise;
        return HttpResponse.json({
          items: [{ asOf: todayInWarsaw(), amount: '1100.00', note: null }],
          totalCount: 1,
          page: 1,
          pageSize: 2,
        });
      }),
    );
    renderPage();

    await userEvent.type(screen.getByLabelText('XTB IKE'), '850');
    const save = screen.getByRole('button', { name: 'Save 1 balance' });
    expect(save).toBeDisabled();
    answer.resolve(undefined);

    expect(await screen.findByText(/This replaces 1.100.00 PLN/)).toBeInTheDocument();
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
  });

  it.each([
    ['the field is left', (date: HTMLElement) => fireEvent.blur(date)],
    ['Enter is pressed', (date: HTMLElement) => fireEvent.keyDown(date, { key: 'Enter' })],
  ])('says that a date is wrong once %s, not while it is typed', async (_, finish) => {
    serveHistory(vi.fn());
    renderPage();

    await chooseDate('0002-08-01');
    const date = screen.getByLabelText('Date');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Not toBeInvalid(): `min` and `max` alone satisfy that.
    expect(date).toHaveAttribute('aria-invalid', 'false');

    finish(date);
    expect(date).toHaveAttribute('aria-invalid', 'true');
    expect(date).toHaveAccessibleDescription(screen.getByRole('alert').textContent);
  });

  it('keeps the notes when the text of the date changes but the date does not', async () => {
    serveHistory(vi.fn());
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');
    const note = screen.getByLabelText('Note for XTB IKE');
    await userEvent.type(note, 'after the fee');
    const date = screen.getByLabelText('Date');

    await userEvent.type(date, ' ');

    expect((date as HTMLInputElement).value.endsWith(' ')).toBe(true);
    expect(note).toHaveValue('after the fee');
  });

  it.each([
    ['its last character', (text: string) => text.slice(-1)],
    ['its year', (text: string) => text.slice(-4)],
    ['all of it', (text: string) => text],
  ])('keeps the notes when the same date is typed again after deleting %s', async (_, part) => {
    serveHistory(vi.fn());
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');
    await userEvent.type(screen.getByLabelText('Note for XTB IKE'), 'after the fee');
    const date = screen.getByLabelText<HTMLInputElement>('Date');
    const text = date.value;
    const deleted = part(text);

    await userEvent.type(date, '{Backspace}'.repeat(deleted.length));
    expect(date).toHaveValue(text.slice(0, text.length - deleted.length));
    await userEvent.type(date, deleted);

    expect(date).toHaveValue(text);
    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('after the fee');
  });

  it('brings the notes up again after another whole date on the way to the same one', async () => {
    serveHistory(vi.fn());
    renderPage();
    await chooseDate('22 Dec 2025');
    await userEvent.type(screen.getByLabelText('XTB IKE'), '850');
    await userEvent.type(screen.getByLabelText('Note for XTB IKE'), 'after the fee');

    // One digit of the day deleted leaves a real date.
    await chooseDate('2 Dec 2025');
    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('');
    await chooseDate('22 Dec 2025');

    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('after the fee');
  });

  it('shows and sends no note of another date', async () => {
    const sent = vi.fn();
    serveHistory(sent);
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');
    await userEvent.type(screen.getByLabelText('Note for XTB IKE'), 'after the fee');
    const date = screen.getByLabelText('Date');

    await userEvent.clear(date);
    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('after the fee');
    await userEvent.type(date, '2026-09-10');

    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('');
    const save = screen.getByRole('button', { name: /^Save/ });
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
    await userEvent.click(save);
    await waitFor(() => {
      expect(sent).toHaveBeenCalledWith({
        asOf: '2026-09-10',
        entries: [{ walletId: 'w1', amount: '850', note: null }],
      });
    });
  });

  it('takes no note while there is no date, so an unseen saved one is not replaced', async () => {
    serveHistory(vi.fn());
    renderPage();
    const amount = await chooseDate('2026-09-15');
    await screen.findByText(/This replaces/);
    await userEvent.type(amount, '850');

    await userEvent.clear(screen.getByLabelText('Date'));
    await userEvent.type(screen.getByLabelText('Note for XTB IKE'), 'x');
    await chooseDate('2026-09-15');

    await screen.findByText(/This replaces/);
    expect(screen.getByLabelText('Note for XTB IKE')).toHaveValue('bonus');
  });

  it('asks before leaving with only a note of a date that is no longer chosen', async () => {
    serveHistory(vi.fn());
    renderPage();
    const amount = await chooseDate('2026-09-15');
    await userEvent.type(amount, '850');
    await userEvent.type(screen.getByLabelText('Note for XTB IKE'), ' and more');

    await chooseDate('2026-09-10');
    await userEvent.clear(amount);

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('hides the date error again while wrong text is typed further', async () => {
    serveHistory(vi.fn());
    renderPage();
    await screen.findByLabelText('XTB IKE');
    const date = screen.getByLabelText('Date');
    await userEvent.clear(date);
    await userEvent.type(date, '31.02');
    await userEvent.tab();
    expect(date).toHaveAttribute('aria-invalid', 'true');

    await userEvent.type(date, '.');

    expect(date).toHaveAttribute('aria-invalid', 'false');
  });

  it.each(['2026-08-31', '2026-08-01'])(
    'says there is no earlier balance, not none at all, on %s',
    async (date) => {
      serveHistory(vi.fn());
      renderPage();

      await chooseDate(date);

      expect(await screen.findByText('No earlier balance')).toBeInTheDocument();
      // Only the wallet that really has none.
      expect(screen.getAllByText('No balance yet')).toHaveLength(1);
    },
  );

  // Like the app's client once a failed background refetch is reset to success to keep the data.
  function keepDataOnError() {
    client = new QueryClient({
      queryCache: new QueryCache({
        onError: (_error, query) => {
          if (query.state.data !== undefined) query.setState({ status: 'success', error: null });
        },
      }),
      defaultOptions: { queries: { retry: false } },
    });
  }

  const todays = { asOf: todayInWarsaw(), amount: '1100.00', note: null };
  const historyOfToday = () =>
    HttpResponse.json({ items: [todays], totalCount: 1, page: 1, pageSize: 2 });
  const fail = () => new HttpResponse(null, { status: 500 });

  it('asks the history when a failed wallet refetch was reset to success', async () => {
    keepDataOnError();
    server.use(http.get(`${BASE}/api/investments/wallets/w1/snapshots`, historyOfToday));
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');

    server.use(http.get(`${BASE}/api/investments/wallets`, fail));
    await act(() => client.refetchQueries());

    expect(await screen.findByText(/This replaces 1.100.00 PLN/)).toBeInTheDocument();
  });

  it('blocks and offers a retry when a failed history refetch was reset to success', async () => {
    keepDataOnError();
    let broken = false;
    server.use(
      http.get(`${BASE}/api/investments/wallets`, () =>
        HttpResponse.json({
          items: [{ ...xtb, latestAsOf: todayInWarsaw() }],
          totalCount: 1,
          page: 1,
          pageSize: 100,
        }),
      ),
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () =>
        broken ? fail() : historyOfToday(),
      ),
    );
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');
    const save = screen.getByRole('button', { name: 'Save 1 balance' });
    await waitFor(() => {
      expect(save).toBeEnabled();
    });

    broken = true;
    await act(() => client.refetchQueries());

    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(save).toBeDisabled();
    broken = false;
    await userEvent.click(retry);
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
  });

  it('blocks after a refetch failed offline, and saves again once back online', async () => {
    keepDataOnError();
    // As in the app: offline, a request fails instead of pausing.
    client.setDefaultOptions({
      queries: { retry: false, networkMode: 'always', refetchOnReconnect: true },
    });
    let online = true;
    server.use(
      http.get(`${BASE}/api/investments/wallets`, () =>
        online
          ? HttpResponse.json({ items: [xtb], totalCount: 1, page: 1, pageSize: 100 })
          : HttpResponse.error(),
      ),
      http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () =>
        online ? historyOfToday() : HttpResponse.error(),
      ),
    );
    renderPage();
    await userEvent.type(await screen.findByLabelText('XTB IKE'), '850');
    const save = screen.getByRole('button', { name: 'Save 1 balance' });

    try {
      online = false;
      act(() => {
        onlineManager.setOnline(false);
      });
      await act(() => client.refetchQueries());

      expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(save).toBeDisabled();
    } finally {
      online = true;
      act(() => {
        onlineManager.setOnline(true);
      });
    }
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
  });

  it('shows why the server rejected the batch', async () => {
    server.use(
      http.put(`${BASE}/api/investments/snapshots`, () =>
        HttpResponse.json(
          {
            title: 'Business rule violation',
            detail: 'Nothing was saved. Fix these balances: w1: archived',
            errors: { w1: ['archived'] },
          },
          { status: 422 },
        ),
      ),
    );
    renderPage();

    await userEvent.type(await screen.findByLabelText('XTB IKE'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save 1 balance' }));

    expect(
      await screen.findByText('Nothing was saved. Fix the balances marked below.'),
    ).toBeInTheDocument();
    expect(screen.getByText('archived')).toBeInTheDocument();
    expect(screen.getByLabelText('XTB IKE')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('CheckInPage with a wallet archived in the meantime', () => {
  it.each([
    ['en', 'Save 2 balances', /in the meantime: XTB IKE\. An archived wallet takes no new/],
    ['pl', 'Zapisz 2 salda', /zarchiwizowano portfel: XTB IKE\. Zarchiwizowany portfel nie/],
  ])('names it, since its row is gone (%s)', async (language, button, message) => {
    await i18next.changeLanguage(language);
    let items = [xtb, saxo];
    server.use(
      http.get(`${BASE}/api/investments/wallets`, () =>
        HttpResponse.json({ items, totalCount: items.length, page: 1, pageSize: 100 }),
      ),
      http.put(`${BASE}/api/investments/snapshots`, () => {
        items = [{ ...xtb, isArchived: true }, saxo];
        return HttpResponse.json({ errors: { w1: ['archived'] } }, { status: 422 });
      }),
    );
    try {
      renderPage();

      await userEvent.type(await screen.findByLabelText('XTB IKE'), '5');
      await userEvent.type(screen.getByLabelText('Saxo'), '10');
      await userEvent.click(screen.getByRole('button', { name: button }));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.queryByLabelText('XTB IKE')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Saxo')).toHaveValue('10');
    } finally {
      await act(() => i18next.changeLanguage('en'));
    }
  });
});
