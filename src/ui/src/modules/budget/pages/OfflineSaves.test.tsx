import { queryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  useBudgetMutation,
  useCopyLimitsMutation,
  useExpenseMutation,
  useImportMutation,
  useLimitMutation,
  useRepaymentMutation,
  useStatementPreviewMutation,
} from '../api/queries';
import { budgetQueryKeys } from '../api/queryKeys';
import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';

import ExpensesPage from './ExpensesPage';
import ImportPage from './ImportPage';
import SettlementPage from './SettlementPage';

import type { FakeHouseholdState } from '@/test/utils/householdState';

import { server } from '@/test/mocks/server';
import { HouseholdStateContext } from '@/test/utils/householdState';
import { createWrapper } from '@/test/utils/queryWrapper';

const household: FakeHouseholdState = {
  household: { id: 'h1' },
  myRole: 'Owner',
  myPersonId: 'a',
  members: [
    { personId: 'a', displayName: 'Alex', role: 'Owner', isManaged: false },
    { personId: 'b', displayName: 'Bea', role: 'Adult', isManaged: false },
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

const API = 'http://localhost:5050/api/budget';
const envelope = {
  id: 'a1',
  name: 'Everyday',
  visibility: 'Household',
  ownerPersonId: null,
  isArchived: false,
  revision: 1,
  createdAt: '2026-10-02T10:00:00Z',
};

let online: boolean;
let writes: string[];

function goOnline(value: boolean) {
  online = value;
  act(() => {
    onlineManager.setOnline(value);
  });
}

async function reconnect() {
  goOnline(true);
  await act(() => queryClient.resumePausedMutations());
}

// The real query client, because how it treats a lost connection is what is tested.
function renderAt(path: string) {
  const Wrapper = createWrapper(queryClient);
  render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/budget" element={<BudgetLayout />}>
                <Route path="expenses" element={<ExpensesPage />} />
                <Route path="settlement" element={<SettlementPage />} />
                <Route path="import" element={<ImportPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdStateContext>
    </Wrapper>,
  );
}

beforeEach(() => {
  initI18n([budgetModule]);
  window.localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  online = true;
  writes = [];
  const read = (body: object) => () => (online ? HttpResponse.json(body) : HttpResponse.error());
  const none = { items: [], totalCount: 0, page: 1, pageSize: 10 };
  server.use(
    http.all(`${API}/*`, ({ request }) => {
      if (request.method === 'GET') return undefined;
      writes.push(online ? 'online' : 'offline');
      return online
        ? HttpResponse.json({ repaymentId: 'r1', revision: 1, created: true }, { status: 201 })
        : HttpResponse.error();
    }),
    http.get(API, read({ id: 'b1', currency: 'PLN' })),
    http.get(`${API}/accounts`, read({ ...none, items: [envelope] })),
    http.get(
      `${API}/expenses`,
      read({
        ...none,
        activeCount: 0,
        totalAmount: '0.00',
        yourShareAmount: '0.00',
        dailyTotals: [],
      }),
    ),
    http.get(`${API}/settlements`, read(none)),
    http.get(
      `${API}/settlement`,
      read({
        currency: 'PLN',
        isSettled: false,
        balances: [
          { personId: 'a', displayName: 'Alex', isFormerAdult: false, net: '40.00' },
          { personId: 'b', displayName: 'Bea', isFormerAdult: false, net: '-40.00' },
        ],
        suggestions: [],
      }),
    ),
  );
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.restoreAllMocks();
});

const saves: [name: string, useSave: () => () => Promise<unknown>][] = [
  [
    'a repayment',
    () => {
      const m = useRepaymentMutation();
      return () => m.mutateAsync({ kind: 'record', requestId: 'q', input: {} as never });
    },
  ],
  [
    'a limit',
    () => {
      const m = useLimitMutation();
      return () =>
        m.mutateAsync({
          kind: 'set',
          accountId: 'a1',
          month: '2026-10',
          amount: '5',
          expectedRevision: null,
        });
    },
  ],
  [
    'copying limits',
    () => {
      const m = useCopyLimitsMutation(vi.fn());
      return () => m.mutateAsync({ month: '2026-10', scope: 'shared', owner: null });
    },
  ],
  [
    'an expense',
    () => {
      const m = useExpenseMutation();
      return () => m.mutateAsync({ kind: 'create', requestId: 'q', input: {} as never });
    },
  ],
  [
    'an envelope',
    () => {
      const m = useBudgetMutation();
      return () =>
        m.mutateAsync({ kind: 'create', name: 'X', visibility: 'Household', ownerPersonId: null });
    },
  ],
  [
    'an import',
    () => {
      const m = useImportMutation();
      return () => m.mutateAsync({ requestId: 'q', accountId: 'a1', rows: [] });
    },
  ],
];
const preview: (typeof saves)[number] = [
  'an import preview',
  () => {
    const m = useStatementPreviewMutation();
    return () => m.mutateAsync({ accountId: 'a1', file: new File(['x'], 'x.csv') });
  },
];

describe('a save in Budget', () => {
  it.each([...saves, preview])(
    '%s: fails at once when offline and is not sent later',
    async (_, useSave) => {
      const { result } = renderHook(useSave, { wrapper: createWrapper(queryClient) });
      goOnline(false);
      const failed = vi.fn();
      result.current().catch(failed);
      await waitFor(() => {
        expect(failed).toHaveBeenCalled();
      });

      await reconnect();
      expect(writes).toEqual(['offline']);
    },
  );

  it.each(saves)(
    '%s: stays pending online until the lists are loaded again',
    async (_, useSave) => {
      let load: (() => void) | undefined;
      let isFirst = true;
      const loadList = () => {
        if (isFirst) {
          isFirst = false;
          return Promise.resolve([]);
        }
        return new Promise<never[]>((resolve) => {
          load = () => {
            resolve([]);
          };
        });
      };
      const { result } = renderHook(
        () => ({
          list: useQuery({ queryKey: [...budgetQueryKeys.all(), 'test'], queryFn: loadList }),
          save: useSave(),
        }),
        { wrapper: createWrapper(queryClient) },
      );
      await waitFor(() => {
        expect(result.current.list.isSuccess).toBe(true);
      });
      const saved = vi.fn();
      void result.current.save().then(saved);

      await waitFor(() => {
        expect(load).toBeDefined();
      });
      expect(saved).not.toHaveBeenCalled();
      load?.();
      await waitFor(() => {
        expect(saved).toHaveBeenCalled();
      });
    },
  );
});

it('keeps a new expense in its form when offline, and sends it only when asked again', async () => {
  renderAt('/budget/expenses');
  await userEvent.click(await screen.findByRole('button', { name: 'Add expense' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '12.50');
  const save = await dialog.findByRole('button', { name: 'Save 12.50' });
  await waitFor(() => {
    expect(save).toBeEnabled();
  });
  goOnline(false);
  await userEvent.click(save);

  expect(await dialog.findByText(/Your input is kept/)).toBeInTheDocument();
  expect(dialog.getByLabelText('Amount (PLN)')).toHaveValue('12.50');
  expect(dialog.getByRole('button', { name: 'Save 12.50' })).toBeEnabled();
  await reconnect();
  expect(writes).toEqual(['offline']);

  await waitFor(() => {
    expect(dialog.getByRole('button', { name: 'Save 12.50' })).toBeEnabled();
  });
  await userEvent.click(dialog.getByRole('button', { name: 'Save 12.50' }));
  expect(await screen.findByText('Expense added.')).toBeInTheDocument();
  expect(writes).toEqual(['offline', 'online']);
});

it('offers to undo a payment again when the first try was made offline', async () => {
  renderAt('/budget/settlement');
  await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.type(dialog.getByLabelText('Amount (PLN)'), '10');
  await userEvent.click(dialog.getByRole('button', { name: 'Review' }));
  await userEvent.click(await dialog.findByRole('button', { name: 'Confirm payment' }));
  const undo = await screen.findByRole('button', { name: 'Undo' });
  goOnline(false);
  await userEvent.click(undo);

  expect(await screen.findByText('Could not undo that payment. Try again.')).toBeInTheDocument();
  await reconnect();
  expect(writes).toEqual(['online', 'offline']);

  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByText('Payment undone.')).toBeInTheDocument();
});

it('says that a statement cannot be previewed offline, and keeps the chosen file', async () => {
  renderAt('/budget/import');
  await userEvent.upload(
    await screen.findByLabelText('Statement file'),
    new File(['x'], 'bank.csv', { type: 'text/csv' }),
  );
  goOnline(false);
  await userEvent.click(screen.getByRole('button', { name: 'Preview' }));

  expect(
    await screen.findByText('The statement could not be previewed. Try again.'),
  ).toBeInTheDocument();
  expect(screen.getByText('bank.csv')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  await reconnect();
  expect(writes).toEqual(['offline']);
});
