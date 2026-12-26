import { HouseholdProvider, HouseholdRequired, householdModule } from '@modules/household';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

    expect(await screen.findByText("You're no longer a member of Our home.")).toBeInTheDocument();
  });
});
