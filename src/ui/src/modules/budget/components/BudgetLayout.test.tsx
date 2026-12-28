import { HouseholdProvider, HouseholdRequired, householdModule } from '@modules/household';
import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { budgetModule } from '../index';

import { BudgetLayout } from './BudgetLayout';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'alex' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050';
const HouseholdPage = householdModule.routes[0]?.Component ?? (() => null);
let removed: boolean;
let householdRequests: number;

beforeEach(() => {
  localStorage.clear();
  initI18n([budgetModule, householdModule]);
  removed = false;
  householdRequests = 0;
  server.use(
    http.post(`${BASE}/api/persons/me/sync`, () => HttpResponse.json({ personId: 'alex' })),
    http.get(`${BASE}/api/households/me`, () => {
      householdRequests += 1;
      return removed
        ? new HttpResponse(null, { status: 404 })
        : HttpResponse.json({ id: 'h1', name: 'Our home', myRole: 'Adult', members: [] });
    }),
    http.get(`${BASE}/api/households/invitations/mine`, () => HttpResponse.json([])),
    http.get(`${BASE}/api/persons/me/takeover-requests`, () => HttpResponse.json([])),
    // Both "no budget yet" and "not in a household" answer 404.
    http.get(`${BASE}/api/budget`, () => new HttpResponse(null, { status: 404 })),
  );
});

function renderBudget(client?: QueryClient) {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <ToastProvider>
        <MemoryRouter initialEntries={['/budget']}>
          <HouseholdProvider>
            <HouseholdRequired>
              <Suspense>
                <Routes>
                  <Route path="/household" element={<HouseholdPage />} />
                  <Route path="/budget" element={<BudgetLayout />} />
                </Routes>
              </Suspense>
            </HouseholdRequired>
          </HouseholdProvider>
        </MemoryRouter>
      </ToastProvider>
    </Wrapper>,
  );
}

describe('BudgetLayout without a budget', () => {
  it('keeps the page title, without the month switch, while loading and in the setup', async () => {
    const answer = Promise.withResolvers<undefined>();
    server.use(
      http.get(`${BASE}/api/budget`, async () => {
        await answer.promise;
        return new HttpResponse(null, { status: 404 });
      }),
    );
    renderBudget();

    const title = await screen.findByRole('heading', { level: 1, name: 'Overview' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument();

    answer.resolve(undefined);
    expect(await screen.findByRole('heading', { name: 'Set up Budget' })).toBeInTheDocument();
    expect(title).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument();
  });

  it('asks once whether the person is still a member, and then offers the setup', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderBudget(client);

    expect(await screen.findByRole('heading', { name: 'Set up Budget' })).toBeInTheDocument();

    // The first load and the one check, with nothing left running that could start another.
    await waitFor(() => {
      expect(householdRequests).toBe(2);
      expect(client.isFetching()).toBe(0);
    });
    expect(householdRequests).toBe(2);
  });

  it('sends somebody removed meanwhile to the household page and tells them', async () => {
    server.use(
      http.get(`${BASE}/api/budget`, () => {
        removed = true;
        return new HttpResponse(null, { status: 404 });
      }),
    );
    renderBudget();

    // The household page is loaded lazily, and its first import can take longer than the default second.
    expect(
      await screen.findByText("You're no longer a member of Our home.", {}, { timeout: 10_000 }),
    ).toBeInTheDocument();
  });
});

describe('BudgetLayout when the household check fails', () => {
  // The app's own client, with its retries and error handling; only the backoff is taken out.
  const defaults = queryClient.getDefaultOptions();

  beforeEach(() => {
    queryClient.clear();
    queryClient.setDefaultOptions({
      ...defaults,
      queries: { ...defaults.queries, retryDelay: 0 },
    });
  });

  afterEach(() => {
    queryClient.clear();
    queryClient.setDefaultOptions(defaults);
  });

  it.each([
    { status: 429, checks: 1 },
    // One request and the client's three retries.
    { status: 500, checks: 4 },
  ])('does not ask again after a $status', async ({ status, checks }) => {
    server.use(
      http.get(`${BASE}/api/households/me`, () => {
        householdRequests += 1;
        return householdRequests === 1
          ? HttpResponse.json({ id: 'h1', name: 'Our home', myRole: 'Adult', members: [] })
          : new HttpResponse(null, { status });
      }),
    );
    renderBudget(queryClient);

    expect(await screen.findByRole('heading', { name: 'Set up Budget' })).toBeInTheDocument();
    await waitFor(() => {
      expect(householdRequests).toBe(1 + checks);
      expect(queryClient.isFetching()).toBe(0);
    });

    // A loop would send more within this window, so it must run out without seeing one.
    await expect(
      waitFor(
        () => {
          expect(householdRequests).toBeGreaterThan(1 + checks);
        },
        { timeout: 500 },
      ),
    ).rejects.toThrow();
    await act(() => Promise.resolve());
    expect(queryClient.isFetching()).toBe(0);
    expect(screen.getByRole('heading', { name: 'Set up Budget' })).toBeInTheDocument();
  });
});
