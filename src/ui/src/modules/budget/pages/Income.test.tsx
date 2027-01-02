import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';
import { currentMonth, monthEnd, todayLocal } from '../lib/dates';

import IncomePage from './IncomePage';

import type { Income } from '../types';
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

const INCOMES = 'http://localhost:5050/api/budget/incomes';
const income = (over: Partial<Income> = {}): Income => ({
  id: 'i1',
  amount: '5000.00',
  receivedOn: todayLocal(),
  source: 'Salary',
  note: null,
  visibility: 'Personal',
  ownerPersonId: 'me',
  addedByPersonId: 'me',
  addedByDisplayName: 'Alex',
  revision: 2,
  createdAt: '2026-10-01T10:00:00Z',
  isVoided: false,
  ...over,
});

let incomes: Income[];
let asked: URLSearchParams[];
let sent: { method: string; path: string; body: Record<string, unknown> }[];
let refuse: number | null;
let onRefuse: () => void;

function renderAt(path = '/budget/income') {
  const Wrapper = createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/budget" element={<BudgetLayout />}>
                <Route path="income" element={<IncomePage />} />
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
  household.myRole = 'Owner';
  incomes = [income()];
  asked = [];
  sent = [];
  refuse = null;
  onRefuse = () => undefined;
  const save = async ({ request }: { request: Request }) => {
    sent.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body: (await request.json()) as Record<string, unknown>,
    });
    if (refuse === null)
      return HttpResponse.json({ incomeId: 'i1', revision: 3, created: request.method === 'POST' });
    const status = refuse;
    refuse = null;
    onRefuse();
    return new HttpResponse(null, { status });
  };
  server.use(
    http.get('http://localhost:5050/api/budget', () =>
      HttpResponse.json({ id: 'b1', currency: 'PLN' }),
    ),
    http.get(INCOMES, ({ request }) => {
      const query = new URL(request.url).searchParams;
      asked.push(query);
      const shared = query.get('scope') === 'shared';
      const items = incomes.filter(
        (i) =>
          i.receivedOn >= (query.get('from') ?? '') &&
          i.receivedOn <= (query.get('to') ?? '9999') &&
          (i.visibility === 'Household') === shared &&
          (query.get('includeVoided') === 'true' || !i.isVoided),
      );
      return HttpResponse.json({
        items,
        totalCount: items.length,
        page: 1,
        pageSize: 25,
        totalAmount: '5000.00',
      });
    }),
    http.get(`${INCOMES}/:id`, ({ params }) => {
      const found = incomes.find((i) => i.id === params.id);
      return found ? HttpResponse.json(found) : new HttpResponse(null, { status: 404 });
    }),
    http.post(INCOMES, save),
    http.put(`${INCOMES}/:id`, save),
    http.post(`${INCOMES}/:id/void`, save),
  );
});

const openMenu = async (item: string) => {
  await userEvent.click(await screen.findByRole('button', { name: /^Actions for Salary/ }));
  await userEvent.click(await screen.findByRole('menuitem', { name: item }));
  return screen.findByRole('dialog');
};

describe('Income', () => {
  it('asks for the month and the scope of the address', async () => {
    renderAt('/budget/income?month=2026-11&scope=personal&owner=kid');
    await waitFor(() => {
      expect(Object.fromEntries(asked[0] ?? [])).toEqual({
        scope: 'personal',
        ownerPersonId: 'kid',
        from: '2026-11-01',
        to: '2026-11-30',
        page: '1',
        pageSize: '25',
      });
    });
    expect(screen.getByRole('radiogroup', { name: 'Income scope' })).toBeInTheDocument();
  });

  it('says of each income who sees it, and marks it as money that came in', async () => {
    incomes = [
      income(),
      income({ id: 'i2', source: 'Allowance', ownerPersonId: 'kid', amount: '20.00' }),
      income({ id: 'i3', source: 'Rent from a tenant', visibility: 'Household' }),
    ];
    const { unmount } = renderAt('/budget/income?scope=personal');
    const mine = (await screen.findByText('Salary')).closest('li') as HTMLElement;
    expect(within(mine).getByText('Private')).toBeInTheDocument();
    expect(mine).toHaveTextContent(/\+\s?5.?000\.00/);
    const theirs = screen.getByText('Allowance').closest('li') as HTMLElement;
    expect(within(theirs).getByText('Private · Sam')).toBeInTheDocument();
    unmount();

    renderAt();
    const shared = (await screen.findByText('Rent from a tenant')).closest('li') as HTMLElement;
    expect(within(shared).getByText('Shared')).toBeInTheDocument();
  });

  it('adds a private income by default and then shows the list that has it', async () => {
    renderAt();
    await screen.findByText('No income here');
    await userEvent.click(screen.getByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    expect(within(form).getByLabelText('Who can see it')).toHaveDisplayValue('Private');
    await userEvent.type(within(form).getByLabelText('Amount (PLN)'), '5 000,00');
    await userEvent.type(within(form).getByLabelText('Where it came from'), ' Salary ');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({
      clientRequestId: expect.any(String) as string,
      amount: '5000.00',
      receivedOn: todayLocal(),
      source: 'Salary',
      note: null,
      visibility: 'Personal',
      ownerPersonId: 'me',
    });
    expect(await screen.findByText('Salary')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Just mine' })).toBeChecked();
  });

  it('adds a shared income without an owner, and says who will see it', async () => {
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    expect(within(form).getByText(/Only you see private income/)).toBeInTheDocument();
    await userEvent.selectOptions(within(form).getByLabelText('Whose income'), 'Sam');
    expect(within(form).getByText(/all owners and adults of the household/)).toBeInTheDocument();
    await userEvent.selectOptions(within(form).getByLabelText('Who can see it'), 'Shared');
    expect(within(form).getByText(/owners and adults see shared income/)).toBeInTheDocument();
    expect(within(form).queryByLabelText('Whose income')).not.toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText('Amount (PLN)'), '10');
    await userEvent.type(within(form).getByLabelText('Where it came from'), 'Refund of tax');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ visibility: 'Household', ownerPersonId: null });
    });
  });

  it('offers a child neither the shared scope nor another owner', async () => {
    household.myRole = 'Child';
    renderAt('/budget/income?scope=shared&owner=kid');
    await userEvent.click(await screen.findByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    expect(within(form).queryByLabelText('Who can see it')).not.toBeInTheDocument();
    expect(within(form).queryByLabelText('Whose income')).not.toBeInTheDocument();
    expect(asked[0]?.get('scope')).toBe('personal');
    expect(asked[0]?.has('ownerPersonId')).toBe(false);
  });

  it('sends nothing until the amount and the source are there', async () => {
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    await userEvent.type(within(form).getByLabelText('Amount (PLN)'), '-5');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText('Say where it came from.')).toBeInTheDocument();
    expect(within(form).getByText(/Enter a positive amount/)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it('corrects an income with a reason', async () => {
    renderAt('/budget/income?scope=personal');
    const form = await openMenu('Correct');
    expect(within(form).queryByLabelText('Who can see it')).not.toBeInTheDocument();
    const amount = within(form).getByLabelText('Amount (PLN)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '5100');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText('Enter a reason.')).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await userEvent.type(within(form).getByLabelText('Reason'), 'Raise');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(sent[0]).toEqual({
      method: 'PUT',
      path: '/api/budget/incomes/i1',
      body: {
        clientRequestId: expect.any(String) as string,
        expectedRevision: 2,
        reason: 'Raise',
        amount: '5100',
        receivedOn: todayLocal(),
        source: 'Salary',
        note: null,
      },
    });
  });

  it("keeps what was typed after somebody else's change, and saves against the new version", async () => {
    renderAt('/budget/income?scope=personal');
    const form = await openMenu('Correct');
    const amount = within(form).getByLabelText('Amount (PLN)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '5100');
    await userEvent.type(within(form).getByLabelText('Reason'), 'Raise');
    refuse = 409;
    onRefuse = () => {
      incomes = [income({ revision: 7, source: 'Salary, October' })];
    };
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    expect(await within(form).findByText(/Someone else changed this income/)).toBeInTheDocument();
    expect(amount).toHaveValue('5100');
    expect(within(form).getByLabelText('Where it came from')).toHaveValue('Salary, October');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.body).toMatchObject({
      expectedRevision: 7,
      amount: '5100',
      source: 'Salary, October',
      reason: 'Raise',
    });
    expect(sent[1]?.body.clientRequestId).not.toBe(sent[0]?.body.clientRequestId);
  });

  it('says that an income was voided meanwhile, and offers no further save', async () => {
    renderAt('/budget/income?scope=personal');
    const form = await openMenu('Correct');
    await userEvent.type(within(form).getByLabelText('Reason'), 'Typo');
    refuse = 422;
    onRefuse = () => {
      incomes = [income({ revision: 3, isVoided: true })];
    };
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText(/Someone else voided this income/)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('repeats the same request id when the answer to a save was lost', async () => {
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    await userEvent.type(within(form).getByLabelText('Amount (PLN)'), '10');
    await userEvent.type(within(form).getByLabelText('Where it came from'), 'Gift');
    refuse = 500;
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText(/Could not save/)).toBeInTheDocument();
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.body.clientRequestId).toBe(sent[0]?.body.clientRequestId);
  });

  it('voids an income with a reason and keeps the focus on the page', async () => {
    renderAt('/budget/income?scope=personal');
    const dialog = await openMenu('Void income');
    const confirm = within(dialog).getByRole('button', { name: 'Void income' });
    await userEvent.click(confirm);
    expect(await within(dialog).findByText('Enter a reason.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Entered twice');
    incomes = [income({ isVoided: true, revision: 3 })];
    await userEvent.click(confirm);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/budget/incomes/i1/void',
        body: {
          clientRequestId: expect.any(String) as string,
          expectedRevision: 2,
          reason: 'Entered twice',
        },
      },
    ]);
    expect(await screen.findByText('No income here')).toBeInTheDocument();
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
    });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Show voided income' }));
    expect(await screen.findByText('Voided')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
  });

  it('voids the latest version after a conflict, also when it left the list', async () => {
    renderAt('/budget/income?scope=personal');
    const dialog = await openMenu('Void income');
    const confirm = within(dialog).getByRole('button', { name: 'Void income' });
    expect(within(dialog).getByText(/^Salary · .*5.?000\.00/)).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Entered twice');
    refuse = 409;
    onRefuse = () => {
      incomes = [income({ revision: 7, receivedOn: '2020-01-05', amount: '12.00' })];
    };
    await userEvent.click(confirm);
    expect(await within(dialog).findByText(/Someone else changed this income/)).toBeVisible();
    expect(within(dialog).getByText(/^Salary · .*12\.00/)).toBeVisible();

    await userEvent.click(confirm);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(sent.map((s) => s.body.expectedRevision)).toEqual([2, 7]);
    expect(sent[1]?.body.clientRequestId).not.toBe(sent[0]?.body.clientRequestId);
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    });
  });

  it.each([
    [true, /Someone else voided this income/],
    [false, /the latest version could not be loaded/],
  ])('says why a void was refused when the income is voided: %s', async (voided, message) => {
    renderAt('/budget/income?scope=personal');
    const dialog = await openMenu('Void income');
    const confirm = within(dialog).getByRole('button', { name: 'Void income' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Entered twice');
    refuse = 409;
    onRefuse = () => {
      incomes = voided ? [income({ revision: 3, isVoided: true })] : [];
    };
    await userEvent.click(confirm);
    expect(await within(dialog).findByText(message)).toBeVisible();
    if (voided) expect(confirm).toBeDisabled();
    else expect(confirm).toBeEnabled();
  });

  it('moves the focus to the month when a correction takes the row out of it', async () => {
    renderAt('/budget/income?scope=personal');
    const form = await openMenu('Correct');
    await userEvent.type(within(form).getByLabelText('Reason'), 'Wrong month');
    incomes = [income({ receivedOn: '2020-01-05' })];
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    });
    expect(screen.queryByText('Salary')).not.toBeInTheDocument();
  });

  it('shows the month and the person of a new income', async () => {
    renderAt('/budget/income?scope=personal&owner=kid&page=2');
    await userEvent.click(await screen.findByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    expect(within(form).getByLabelText('Whose income')).toHaveDisplayValue('Sam');
    await userEvent.type(within(form).getByLabelText('Amount (PLN)'), '20');
    await userEvent.type(within(form).getByLabelText('Where it came from'), 'Allowance');
    const date = within(form).getByLabelText('Received on');
    await userEvent.clear(date);
    await userEvent.type(date, '2026-03-05');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(Object.fromEntries(asked.at(-1) ?? [])).toMatchObject({
        scope: 'personal',
        ownerPersonId: 'kid',
        from: '2026-03-01',
        page: '1',
      });
    });
    expect(sent[0]?.body).toMatchObject({ ownerPersonId: 'kid', receivedOn: '2026-03-05' });
  });

  it('starts again from the first page when the choice changes', async () => {
    server.use(
      http.get(INCOMES, ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query);
        return HttpResponse.json({
          items: incomes,
          totalCount: 60,
          page: Number(query.get('page')),
          pageSize: 25,
          totalAmount: '5000.00',
        });
      }),
    );
    renderAt('/budget/income?scope=personal&page=2');
    await screen.findByText('Salary');
    expect(asked[0]?.get('page')).toBe('2');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show voided income' }));
    await waitFor(() => {
      expect(asked.at(-1)?.get('includeVoided')).toBe('true');
    });
    expect(asked.at(-1)?.get('page')).toBe('1');
  });

  it('asks before it throws away what was typed', async () => {
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'Add income' }));
    const form = await screen.findByRole('dialog');
    await userEvent.type(within(form).getByLabelText('Where it came from'), 'Gift');
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('puts the focus on the first field with an error', async () => {
    renderAt('/budget/income?scope=personal');
    const form = await openMenu('Correct');
    const date = within(form).getByLabelText('Received on');
    await userEvent.clear(date);
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await within(form).findByText('Enter a reason.');
    expect(date).toHaveFocus();
  });

  it('shows the whole time when asked for all months', async () => {
    renderAt('/budget/income?scope=personal');
    await screen.findByText('Salary');
    expect(asked[0]?.get('to')).toBe(monthEnd(currentMonth()));
    await userEvent.click(screen.getByRole('checkbox', { name: 'All months' }));
    await waitFor(() => {
      expect(asked.at(-1)?.has('from')).toBe(false);
    });
    expect(asked.at(-1)?.has('to')).toBe(false);
  });
});
