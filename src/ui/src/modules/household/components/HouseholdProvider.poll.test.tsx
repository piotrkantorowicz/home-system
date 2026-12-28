import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { focusManager, useQuery } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { householdModule } from '../index';
import HouseholdPage from '../pages/HouseholdPage';

import { HouseholdProvider } from './HouseholdProvider';
import { HouseholdRequired } from './HouseholdRequired';

import type { Household } from '../types';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'adult' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050';
const FIVE_MINUTES = 5 * 60_000;
const NOTICE = "You're no longer a member of Our home.";
const HOME: Household = { id: 'home-1', name: 'Our home', myRole: 'Adult', members: [] };

let answer: () => Response;
let loads: number;
let listLoads: number;

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
}

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

/** Stands for a page of another module, whose query key holds no household. */
function ShoppingList() {
  const { data } = useQuery({
    queryKey: ['shopping-list'],
    queryFn: async () => {
      const response = await fetch(`${BASE}/stand-in-list`);
      return response.text();
    },
  });
  return (
    <>
      <p>Shopping list</p>
      <p>{data}</p>
    </>
  );
}

/** The app's own client: what a failed background load does to the screen is decided there. */
async function openShoppingList() {
  const Wrapper = createWrapper(queryClient);
  render(
    <Wrapper>
      <ToastProvider>
        <MemoryRouter initialEntries={['/diet-planner']}>
          <HouseholdProvider>
            <HouseholdRequired>
              <Routes>
                <Route path="/household" element={<HouseholdPage />} />
                <Route path="/diet-planner" element={<ShoppingList />} />
              </Routes>
            </HouseholdRequired>
          </HouseholdProvider>
        </MemoryRouter>
      </ToastProvider>
    </Wrapper>,
  );
  expect(await screen.findByText('Shopping list')).toBeInTheDocument();
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  initI18n([householdModule]);
  answer = () => HttpResponse.json(HOME);
  loads = 0;
  listLoads = 0;
  server.use(
    http.get(`${BASE}/stand-in-list`, () => {
      listLoads += 1;
      return HttpResponse.text(`Rows ${String(listLoads)}`);
    }),
    http.get(`${BASE}/api/households/me`, () => {
      loads += 1;
      return answer();
    }),
    http.post(`${BASE}/api/persons/me/sync`, () => HttpResponse.json({ personId: 'adult' })),
    http.get(`${BASE}/api/households/invitations/mine`, () => HttpResponse.json([])),
    http.get(`${BASE}/api/persons/me/takeover-requests`, () => HttpResponse.json([])),
  );
});

afterEach(() => {
  queryClient.clear();
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the membership check of an app that stays open', () => {
  it('loads the household again about every five minutes', async () => {
    await openShoppingList();

    await advance(FIVE_MINUTES - 10_000);
    expect(loads).toBe(1);
    await advance(11_000);
    expect(loads).toBe(2);
    await advance(FIVE_MINUTES + 1_000);
    expect(loads).toBe(3);
  });

  it('tells a removed person, and then stops asking', async () => {
    await openShoppingList();
    answer = () => new HttpResponse(null, { status: 404 });

    await advance(FIVE_MINUTES + 1_000);
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(screen.queryByText('Shopping list')).not.toBeInTheDocument();
    const afterRemoval = loads;

    await advance(2 * FIVE_MINUTES);
    expect(loads).toBe(afterRemoval);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it('loads an open page again when the check finds another household', async () => {
    await openShoppingList();
    expect(await screen.findByText('Rows 1')).toBeInTheDocument();
    answer = () => HttpResponse.json({ ...HOME, id: 'home-2', name: 'New home' });

    await advance(FIVE_MINUTES + 1_000);

    expect(await screen.findByText('Rows 2')).toBeInTheDocument();
  });

  it('leaves an open page alone when the household is the same', async () => {
    await openShoppingList();
    expect(await screen.findByText('Rows 1')).toBeInTheDocument();
    answer = () => HttpResponse.json({ ...HOME, name: 'Renamed home' });

    await advance(FIVE_MINUTES + 1_000);

    expect(loads).toBe(2);
    expect(listLoads).toBe(1);
  });

  it('sends nothing while the tab is hidden', async () => {
    await openShoppingList();
    setVisibility('hidden');

    await advance(3 * FIVE_MINUTES);

    expect(loads).toBe(1);
  });

  it.each([403, 500])('changes nothing on screen when a check fails with %s', async (status) => {
    await openShoppingList();
    expect(await screen.findByText('Rows 1')).toBeInTheDocument();
    const before = document.body.innerHTML;
    answer = () => new HttpResponse(null, { status });

    // Long enough for the retries of a server error too.
    await advance(FIVE_MINUTES + 30_000);

    expect(loads).toBeGreaterThan(1);
    expect(document.body.innerHTML).toBe(before);
  });
});
