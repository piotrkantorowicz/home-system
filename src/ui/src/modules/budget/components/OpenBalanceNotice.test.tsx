import i18n, { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { budgetModule } from '../index';

import { OpenBalanceNotice } from './OpenBalanceNotice';

import type { FakeHouseholdState } from '@/test/utils/householdState';

import { server } from '@/test/mocks/server';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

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
let client: QueryClient;
let settlementRequests: number;

function serve({ budget = 200, settlement = 200, net = '-12.50' } = {}) {
  server.use(
    http.get(`${BASE}/api/budget`, () =>
      budget === 200
        ? HttpResponse.json({ id: 'b1', currency: 'PLN' })
        : new HttpResponse(null, { status: budget }),
    ),
    http.get(`${BASE}/api/budget/settlement`, () => {
      settlementRequests += 1;
      return settlement === 200
        ? HttpResponse.json({
            currency: 'PLN',
            isSettled: net === '0.00',
            balances: [{ personId: 'b', displayName: 'Bea', isFormerAdult: false, net }],
            suggestions: [],
          })
        : new HttpResponse(null, { status: settlement });
    }),
  );
}

function renderNotice({ role = 'Owner', personId = 'b', isSelf = false } = {}) {
  const state: FakeHouseholdState = {
    household: { id: 'h1' },
    myRole: role,
    myPersonId: 'a',
    members: [],
  };
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <HouseholdStateContext value={state}>
        <OpenBalanceNotice personId={personId} name="Bea" isSelf={isSelf} />
      </HouseholdStateContext>
    </Wrapper>,
  );
}

const UNKNOWN = /The settlement balance cannot be shown here/;

beforeEach(() => {
  localStorage.clear();
  initI18n([budgetModule]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  settlementRequests = 0;
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('OpenBalanceNotice', () => {
  it.each([
    ['-12.50', false, /Open balance: Bea still owes/],
    ['12.50', false, /Open balance: Bea is still owed/],
    ['-12.50', true, /Open balance: you still owe/],
    ['12.50', true, /Open balance: you are still owed/],
  ])('shows an open balance of %s (self: %s)', async (net, isSelf, text) => {
    serve({ net });
    renderNotice({ isSelf });

    const notice = await screen.findByText(text);

    expect(notice).toHaveTextContent(/12\.50.*those who stay can still settle it/);
  });

  it('shows the open balance in Polish', async () => {
    await i18n.changeLanguage('pl');
    serve();
    renderNotice();

    expect(await screen.findByText(/Otwarte saldo \(Bea\), do zapłacenia/)).toBeInTheDocument();
  });

  it.each([
    ['a settled person', { net: '0.00' }, 'b'],
    ['somebody without a ledger history', {}, 'c'],
  ])('says nothing about %s', async (_, options, personId) => {
    serve(options);
    const { container } = renderNotice({ personId });

    await waitFor(() => {
      expect(settlementRequests).toBe(1);
      expect(container).toBeEmptyDOMElement();
    });
  });

  it('says nothing when Budget was never set up', async () => {
    serve({ budget: 404 });
    const { container } = renderNotice();

    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
    expect(settlementRequests).toBe(0);
  });

  it.each([{ budget: 500 }, { settlement: 500 }, { settlement: 403 }])(
    'says in general words that the balance cannot be shown (%o)',
    async (failure) => {
      serve(failure);
      renderNotice();

      expect(await screen.findByText(UNKNOWN)).toBeInTheDocument();
    },
  );

  it.each(['Child', 'Guest'])('asks for nothing when a %s is looking', (role) => {
    // No handler: a request would be an unhandled one.
    renderNotice({ role, isSelf: true });

    expect(screen.getByText(UNKNOWN)).toBeInTheDocument();
    expect(client.isFetching()).toBe(0);
  });

  it('keeps no budget rows once the dialog is gone', async () => {
    serve();
    const { unmount } = renderNotice();
    await screen.findByText(/Bea still owes/);

    unmount();

    expect(client.getQueryCache().findAll({ queryKey: ['budget'] })).toHaveLength(0);
  });
});
