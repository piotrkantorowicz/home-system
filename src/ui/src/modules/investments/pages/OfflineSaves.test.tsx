import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';

import CheckInPage from './CheckInPage';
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

const API = 'http://localhost:5050/api/investments';
const wallet: Wallet = {
  id: 'w1',
  name: 'XTB main',
  institution: 'XTB',
  kind: 'Brokerage',
  currency: 'PLN',
  visibility: 'Shared',
  ownerPersonId: 'me',
  ownerName: 'Alex',
  isArchived: false,
  version: 1,
  createdAt: '2026-01-01T10:00:00Z',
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
const recorded = { recordedByName: 'Alex', recordedAt: '2026-09-01T10:00:00Z', note: null };
const page = (items: unknown[]) =>
  HttpResponse.json({ items, totalCount: items.length, page: 1, pageSize: 20 });

let online: boolean;
let writes: string[];

// The real query client, because how it treats a lost connection is part of what is tested.
function renderAt(url: string) {
  const Wrapper = createWrapper(queryClient);
  render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[url]}>
            <Routes>
              <Route path="/investments/check-in" element={<CheckInPage />} />
              <Route path="/investments/wallets/:id" element={<WalletDetailPage />} />
              <Route path="/investments" element={<p>Dashboard</p>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdStateContext>
    </Wrapper>,
  );
}

function goOnline(value: boolean) {
  online = value;
  act(() => {
    onlineManager.setOnline(value);
  });
}

beforeEach(() => {
  initI18n([investmentsModule]);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  online = true;
  writes = [];
  const read = (answer: () => Response) => () => (online ? answer() : HttpResponse.error());
  server.use(
    http.all(`${API}/*`, ({ request }) => {
      if (request.method === 'GET') return undefined;
      writes.push(`${request.method} ${online ? 'online' : 'offline'}`);
      return online ? new HttpResponse(null, { status: 204 }) : HttpResponse.error();
    }),
    http.get(
      `${API}/wallets`,
      read(() => page([wallet])),
    ),
    http.get(
      `${API}/wallets/w1`,
      read(() => HttpResponse.json(wallet)),
    ),
    http.get(
      `${API}/wallets/w1/snapshots`,
      read(() =>
        page([
          {
            ...recorded,
            asOf: '2026-09-01',
            amount: '300.00',
            previousAmount: null,
            change: null,
            updatedAt: '2026-09-01T10:00:00Z',
            amountPln: '300.00',
            rate: null,
            rateMissing: false,
          },
        ]),
      ),
    ),
    http.get(
      `${API}/wallets/w1/contributions`,
      read(() =>
        page([
          { ...recorded, id: 'c1', date: '2026-08-01', direction: 'Deposit', amount: '250.00' },
        ]),
      ),
    ),
    http.get(
      `${API}/net-worth`,
      read(() =>
        HttpResponse.json({
          asOf: '2026-09-02',
          scope: 'household',
          total: '300.00',
          incomplete: false,
          byKind: [],
          byOwner: [],
          ratesUsed: [],
          invested: null,
          gain: null,
          wallets: [],
        }),
      ),
    ),
  );
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.restoreAllMocks();
});

const forms = [
  {
    what: 'a balance',
    url: '/investments/wallets/w1',
    field: 'Balance (PLN)',
    save: 'Save balance',
    error: "Couldn't save the balance. Try again.",
  },
  {
    what: 'a deposit',
    url: '/investments/wallets/w1',
    field: 'Amount (PLN)',
    save: 'Save',
    error: "Couldn't save. Try again.",
  },
  {
    what: 'a check-in',
    url: '/investments/check-in',
    field: 'XTB main',
    save: 'Save 1 balance',
    error: "Couldn't save the balance. Try again.",
  },
];

it.each(forms)(
  'fails to save $what at once when offline, and sends it only when asked again',
  async ({ url, field, save, error }) => {
    renderAt(url);
    await userEvent.type(await screen.findByLabelText(field), '850');
    goOnline(false);
    await userEvent.click(screen.getByRole('button', { name: save }));

    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saving…' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(field)).toHaveValue('850');
    expect(screen.getByRole('button', { name: save })).toBeEnabled();

    goOnline(true);
    await act(() => queryClient.resumePausedMutations());
    expect(writes).toEqual([expect.stringContaining('offline')]);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: save })).toBeEnabled();
    });
    await userEvent.click(screen.getByRole('button', { name: save }));
    await waitFor(() => {
      expect(writes).toEqual([
        expect.stringContaining('offline'),
        expect.stringContaining('online'),
      ]);
    });
  },
);

it.each([
  {
    what: 'a balance',
    open: /Delete balance/,
    error: "Couldn't delete the balance. Try again.",
  },
  { what: 'a deposit', open: /Delete Deposit of/, error: "Couldn't delete. Try again." },
])(
  'fails to delete $what at once when offline, and does not delete it later',
  async ({ open, error }) => {
    renderAt('/investments/wallets/w1');
    const opener = await screen.findByRole('button', { name: open });
    goOnline(false);
    await userEvent.click(opener);
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }),
    );

    expect(await screen.findByText(error)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    goOnline(true);
    await act(() => queryClient.resumePausedMutations());
    expect(writes).toEqual(['DELETE offline']);
  },
);

it.each([
  { answer: 'success', reply: () => new HttpResponse(null, { status: 204 }) },
  { answer: 'a refusal', reply: () => new HttpResponse(null, { status: 422 }) },
  { answer: 'no answer', reply: () => HttpResponse.error() },
])(
  'online, keeps the deposit form locked after $answer until the list is loaded again',
  async ({ reply }) => {
    renderAt('/investments/wallets/w1');
    await userEvent.type(await screen.findByLabelText('Amount (PLN)'), '850');
    await screen.findByRole('button', { name: /Delete Deposit of/ });
    let load: (() => void) | undefined;
    server.use(
      http.post(`${API}/wallets/w1/contributions`, reply),
      http.get(`${API}/wallets/w1/contributions`, async () => {
        await new Promise<void>((resolve) => {
          load = resolve;
        });
        return page([]);
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(load).toBeDefined();
    });
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    load?.();
    expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
  },
);
