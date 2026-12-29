import { queryClient } from '@shared/api/queryClient';
import { LeaveGuard } from '@shared/components/layout/LeaveGuard';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { investmentsModule } from '../index';

import InvestmentsPage from './InvestmentsPage';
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
const empty: Wallet = {
  id: 'w1',
  name: 'Wrong currency',
  institution: 'XTB',
  kind: 'Brokerage',
  currency: 'USD',
  visibility: 'Shared',
  ownerPersonId: 'me',
  ownerName: 'Alex',
  isArchived: false,
  version: 3,
  createdAt: '2026-09-01T10:00:00Z',
  canChangeVisibility: true,
  canDelete: true,
  latestBalance: null,
  latestAsOf: null,
  latestBalancePln: null,
  previousBalance: null,
  changeSincePrevious: null,
  rate: null,
  rateMissing: false,
};

/** The server's wallet; `null` once it is deleted. */
let stored: Wallet | null;
/** Every request after the first delete, so that a read of the gone wallet shows. */
let afterDelete: string[];
let deletes: number;

const defaults = queryClient.getDefaultOptions();

function serveDelete(answer: () => Response) {
  server.use(
    http.delete(`${BASE}/api/investments/wallets/w1`, () => {
      deletes += 1;
      return answer();
    }),
  );
}

beforeEach(() => {
  initI18n([investmentsModule]);
  queryClient.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, retryDelay: 0 },
  });
  stored = empty;
  afterDelete = [];
  deletes = 0;
  const none = { items: [], totalCount: 0, page: 1, pageSize: 20 };
  server.use(
    http.get(`${BASE}/api/investments/wallets`, async () => {
      // The refresh after a delete hangs: the list has to be right without it.
      if (deletes > 0 && !stored) await delay('infinite');
      const items = stored ? [stored] : [];
      return HttpResponse.json({ items, totalCount: items.length, page: 1, pageSize: 100 });
    }),
    http.get(`${BASE}/api/investments/wallets/w1`, () => {
      if (deletes > 0) afterDelete.push('wallet');
      return stored ? HttpResponse.json(stored) : new HttpResponse(null, { status: 404 });
    }),
    http.get(`${BASE}/api/investments/wallets/w1/snapshots`, () => {
      if (deletes > 0) afterDelete.push('snapshots');
      return HttpResponse.json(none);
    }),
    http.get(`${BASE}/api/investments/wallets/w1/contributions`, () => {
      if (deletes > 0) afterDelete.push('contributions');
      return HttpResponse.json(none);
    }),
    http.get(`${BASE}/api/investments/net-worth`, () => new HttpResponse(null, { status: 404 })),
    http.get(
      `${BASE}/api/investments/net-worth/history`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  );
  serveDelete(() => {
    stored = null;
    return new HttpResponse(null, { status: 204 });
  });
});

afterEach(() => {
  queryClient.clear();
  queryClient.setDefaultOptions(defaults);
});

function renderPage(url = '/investments/wallets/w1') {
  const Wrapper = createWrapper(queryClient);
  render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[url]}>
            {/* The app's shell keeps one `main` across its pages. */}
            <main tabIndex={-1}>
              <Link to="/elsewhere">Elsewhere</Link>
              <Routes>
                <Route path="/elsewhere" element={<h1>Another page</h1>} />
                <Route path="/investments" element={<InvestmentsPage />} />
                <Route path="/investments/wallets/:id" element={<WalletDetailPage />} />
              </Routes>
            </main>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdStateContext>
    </Wrapper>,
  );
}

const deleteButton = () => screen.findByRole('button', { name: 'Delete' });

async function ask() {
  await userEvent.click(await deleteButton());
  return within(await screen.findByRole('dialog', { name: 'Delete Wrong currency?' }));
}

describe('deleting a wallet', () => {
  it('asks first, and cancelling keeps the wallet', async () => {
    renderPage();
    const dialog = await ask();

    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deletes).toBe(0);
    expect(await deleteButton()).toHaveFocus();
  });

  it('leaves without a question about a balance typed for the deleted wallet', async () => {
    // Only a data router can hold back a navigation.
    const router = createMemoryRouter(
      [
        {
          element: (
            <main tabIndex={-1}>
              <LeaveGuard />
              <Outlet />
            </main>
          ),
          children: [
            { path: '/investments', element: <h1>Wallet list</h1> },
            { path: '/investments/wallets/:id', element: <WalletDetailPage /> },
          ],
        },
      ],
      { initialEntries: ['/investments/wallets/w1'] },
    );
    const Wrapper = createWrapper(queryClient);
    render(
      <Wrapper>
        <HouseholdStateContext value={{ ...household }}>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </HouseholdStateContext>
      </Wrapper>,
    );
    await userEvent.type(await screen.findByLabelText('Balance (USD)'), '5');
    const dialog = await ask();
    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('heading', { name: 'Wallet list' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('is offered only while the wallet can be deleted', async () => {
    stored = { ...empty, canDelete: false };
    renderPage();
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

    stored = empty;
    await queryClient.invalidateQueries();

    expect(await deleteButton()).toBeInTheDocument();
  });

  it('goes to the list without the wallet, and never says that it was not found', async () => {
    // From the list, so that the list is cached with the wallet in it.
    renderPage('/investments');
    await userEvent.click(await screen.findByRole('link', { name: 'Wrong currency' }));
    const dialog = await ask();
    let notFound = false;
    const watch = new MutationObserver(() => {
      notFound ||= document.body.textContent.includes('Wallet not found');
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });

    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Net worth' })).toBeInTheDocument();
    expect(await screen.findByText('Wallet deleted.')).toBeInTheDocument();
    expect(await screen.findByText('No wallets yet')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
    watch.disconnect();
    expect(notFound).toBe(false);
    expect(afterDelete).toEqual([]);
    // Nothing about the wallet is left to show on the way back.
    await waitFor(() => {
      expect(
        queryClient.getQueryCache().findAll({ predicate: (q) => q.queryKey.includes('w1') }),
      ).toEqual([]);
    });
  });

  it('does not pull the person back when the answer comes after they left', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.delete(`${BASE}/api/investments/wallets/w1`, async () => {
        deletes += 1;
        await held;
        stored = null;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    const dialog = await ask();
    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(deletes).toBe(1);
    });

    // As the browser's Back button does: the modal dialog does not stop it.
    fireEvent.click(screen.getByText('Elsewhere'));
    answer();

    expect(await screen.findByText('Wallet deleted.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Another page' })).toBeInTheDocument();
  });

  it('leaves a wallet that answers 404 without claiming to have deleted it', async () => {
    serveDelete(() => {
      stored = null;
      return new HttpResponse(null, { status: 404 });
    });
    renderPage();
    const dialog = await ask();

    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('This wallet is no longer available.')).toBeInTheDocument();
    expect(screen.queryByText('Wallet deleted.')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Net worth' })).toBeInTheDocument();
  });

  it.each([
    [204, 'Usunięto portfel.'],
    [404, 'Ten portfel nie jest już dostępny.'],
  ])('tells it in Polish after a %i', async (status, text) => {
    serveDelete(() => {
      stored = null;
      return new HttpResponse(null, { status });
    });
    await i18next.changeLanguage('pl');
    try {
      renderPage();
      await userEvent.click(await screen.findByRole('button', { name: 'Usuń' }));
      const dialog = within(await screen.findByRole('dialog'));

      await userEvent.click(dialog.getByRole('button', { name: 'Usuń' }));

      expect(await screen.findByText(text)).toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('en');
    }
  });

  it('says that nothing was deleted once something is recorded, and stops offering it', async () => {
    serveDelete(() => {
      stored = { ...empty, canDelete: false };
      return new HttpResponse(null, { status: 422 });
    });
    renderPage();
    const dialog = await ask();

    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    expect(await dialog.findByText(/Nothing was deleted/)).toBeInTheDocument();
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
    });
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    // The button that opened the question is gone with it.
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveFocus();
    });
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('lets a delete that lost to another change be asked again', async () => {
    serveDelete(() => new HttpResponse(null, { status: 409 }));
    renderPage();
    const dialog = await ask();

    await userEvent.click(dialog.getByRole('button', { name: 'Delete' }));

    expect(await dialog.findByText(/Nothing was deleted/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });
});
