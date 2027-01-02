import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';
import { BUILT_IN_CATEGORIES } from '../lib/categories';

import BudgetPage from './BudgetPage';
import CategoriesPage from './CategoriesPage';
import ExpenseDetailPage from './ExpenseDetailPage';
import ExpensesPage from './ExpensesPage';

import type { Category } from '../types';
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

const URL_ = 'http://localhost:5050/api/budget/categories';
const GARDEN = '019a0000000070008000000000000001';
const garden: Category = {
  code: GARDEN,
  name: 'Garden',
  icon: 'leaf',
  colour: 'green',
  isArchived: false,
  revision: 4,
};
const change = (code: string, values: Partial<Category>) =>
  categories.map((c) => (c.code === code ? { ...c, ...values } : c));

let categories: Category[];
let sent: { method: string; path: string; body: unknown }[];
/** The answer to the next change; `null` is success. */
let refusal: { status: number; code?: string } | null;

function renderAt(path = '/budget/categories') {
  const Wrapper = createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/budget" element={<BudgetLayout />}>
                <Route index element={<BudgetPage />} />
                <Route path="categories" element={<CategoriesPage />} />
                <Route path="expenses" element={<ExpensesPage />} />
                <Route path="expenses/:id" element={<ExpenseDetailPage />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </HouseholdStateContext>
    </Wrapper>,
  );
}

const openMenu = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
};
const edit = async (name: string) => {
  await openMenu(name);
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  return screen.findByRole('dialog');
};
const save = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
};

beforeEach(() => {
  initI18n([budgetModule]);
  household.myRole = 'Owner';
  categories = [...BUILT_IN_CATEGORIES, garden];
  sent = [];
  refusal = null;
  const answer = async ({ request }: { request: Request }) => {
    sent.push({
      method: request.method,
      path: new URL(request.url).pathname.replace('/api/budget/categories', ''),
      body: await request.json(),
    });
    return refusal
      ? HttpResponse.json(refusal.code ? { code: refusal.code } : {}, { status: refusal.status })
      : new HttpResponse(null, { status: 204 });
  };
  server.use(
    http.get('http://localhost:5050/api/budget', () =>
      HttpResponse.json({ id: 'b1', currency: 'PLN' }),
    ),
    http.get('http://localhost:5050/api/budget/accounts', () =>
      HttpResponse.json({
        items: [
          {
            id: 'a1',
            name: 'Everyday',
            visibility: 'Household',
            ownerPersonId: null,
            isArchived: false,
            revision: 1,
            createdAt: '2026-10-02T10:00:00Z',
          },
        ],
        totalCount: 1,
        page: 1,
        pageSize: 100,
      }),
    ),
    http.get('http://localhost:5050/api/budget/expenses', () =>
      HttpResponse.json({
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: 25,
        activeCount: 0,
        totalAmount: '0.00',
        yourShareAmount: '0.00',
        dailyTotals: [],
      }),
    ),
    http.get(URL_, () => HttpResponse.json(categories)),
    http.post(URL_, answer),
    http.put(`${URL_}/:code`, answer),
    http.post(`${URL_}/:code/:action`, answer),
  );
});

afterEach(async () => {
  await i18next.changeLanguage('en');
});

describe('Categories', () => {
  it('lists the built-in ones by their translated names and the added ones by their own', async () => {
    await i18next.changeLanguage('pl');
    renderAt();

    const list = await screen.findByRole('list', { name: 'Kategorie' });
    await within(list).findByText('Garden');
    expect(within(list).getByText('Zakupy spożywcze')).toBeVisible();
    expect(within(list).getAllByRole('listitem')).toHaveLength(9);
  });

  it.each(['en', 'pl'])('shows a renamed built-in category by its new name in %s', async (lang) => {
    categories = change('Groceries', { name: 'Food', revision: 1 });
    await i18next.changeLanguage(lang);
    renderAt();

    expect(await screen.findByText('Food')).toBeVisible();
    expect(screen.queryByText(/^(Groceries|Zakupy spożywcze)$/)).not.toBeInTheDocument();
  });

  it('adds one with an icon and a colour, and says who sees the name', async () => {
    renderAt();
    await userEvent.click(await screen.findByRole('button', { name: 'New category' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Everybody who uses this budget sees the name.')).toBeVisible();

    await save();
    expect(await within(dialog).findByText('Enter a name.')).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText('Name'), ' Pets ');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Paw' }));
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Teal' }));
    await save();

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(sent).toEqual([
      { method: 'POST', path: '', body: { name: 'Pets', icon: 'paw-print', colour: 'teal' } },
    ]);
  });

  it('renames a built-in category, and an empty name gives the standard one back', async () => {
    categories = change('Groceries', { name: 'Food', revision: 2 });
    renderAt();
    const dialog = await edit('Food');
    expect(within(dialog).getByText('Leave it empty to use “Groceries”.')).toBeVisible();

    await userEvent.clear(within(dialog).getByLabelText('Name'));
    await save();

    await waitFor(() => {
      expect(sent).toEqual([
        {
          method: 'PUT',
          path: '/Groceries',
          body: { name: '', icon: 'shopping-cart', colour: 'green', expectedRevision: 2 },
        },
      ]);
    });
  });

  it('does not let an added category lose its name', async () => {
    renderAt();
    const dialog = await edit('Garden');

    await userEvent.clear(within(dialog).getByLabelText('Name'));
    await save();

    expect(await within(dialog).findByText('Enter a name.')).toBeVisible();
    expect(sent).toEqual([]);
  });

  it('keeps the form and names the field when the name is taken', async () => {
    refusal = { status: 422, code: 'budget.duplicate_category_name' };
    renderAt();
    const dialog = await edit('Garden');

    await userEvent.type(within(dialog).getByLabelText('Name'), ' 2');
    await save();

    expect(
      await within(dialog).findByText('Another category already has this name.'),
    ).toBeVisible();
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Garden 2');
    expect(within(dialog).getByLabelText('Name')).toBeInvalid();
  });

  it('saves over the other change only after it has said so', async () => {
    renderAt();
    const dialog = await edit('Garden');
    await userEvent.type(within(dialog).getByLabelText('Name'), ' 2');
    refusal = { status: 409 };
    categories = change(GARDEN, { name: 'Yard', revision: 5 });
    await save();
    expect(await within(dialog).findByText(/Someone else changed this category/)).toBeVisible();

    refusal = null;
    await save();

    await waitFor(() => {
      expect(sent.map((s) => (s.body as { expectedRevision: number }).expectedRevision)).toEqual([
        4, 5,
      ]);
    });
  });

  it('archives and restores with the revision, and never offers to archive Other', async () => {
    categories = change('Health', { isArchived: true, revision: 3 });
    renderAt();

    await openMenu('Other');
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await openMenu('Garden');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    await userEvent.click(screen.getByText('Archived · 1'));
    await userEvent.click(screen.getByRole('button', { name: 'Restore Health' }));

    await waitFor(() => {
      expect(sent).toEqual([
        { method: 'POST', path: `/${GARDEN}/archive`, body: { expectedRevision: 4 } },
        { method: 'POST', path: '/Health/restore', body: { expectedRevision: 3 } },
      ]);
    });
  });

  it('moves the focus to the heading when archiving takes the button away', async () => {
    server.use(
      http.post(`${URL_}/:code/:action`, () => {
        categories = change(GARDEN, { isArchived: true });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderAt();
    await openMenu('Garden');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));

    await screen.findByText('Archived · 1');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Categories' })).toHaveFocus();
    });
  });

  it('says why a category cannot be restored', async () => {
    categories = change('Health', { isArchived: true, revision: 3 });
    refusal = { status: 422, code: 'budget.duplicate_category_name' };
    renderAt();

    await userEvent.click(await screen.findByText('Archived · 1'));
    await userEvent.click(screen.getByRole('button', { name: 'Restore Health' }));

    expect(await screen.findByText('Another category already has this name.')).toBeVisible();
  });

  it('shows a child the list without any way to change it', async () => {
    household.myRole = 'Child';
    categories = change('Health', { isArchived: true });
    renderAt();

    expect(await screen.findByText('Garden')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe("The budget's categories elsewhere", () => {
  const chips = async () => {
    const group = await within(await screen.findByRole('dialog')).findByRole('group', {
      name: 'Category',
    });
    return within(group)
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')?.textContent);
  };

  it('offers a new expense the active ones, and starts with one that can be chosen', async () => {
    categories = change('Groceries', { isArchived: true });
    renderAt('/budget/expenses?add=1');

    expect(await chips()).toEqual([
      'Housing',
      'Utilities',
      'Transport',
      'Health',
      'Leisure',
      'Education',
      'Other',
      'Garden',
    ]);
    expect(screen.getByRole('radio', { name: 'Housing' })).toBeChecked();
  });

  it('still records an expense when the list cannot be loaded', async () => {
    server.use(http.get(URL_, () => new HttpResponse(null, { status: 500 })));
    renderAt('/budget/expenses?add=1');

    expect(await chips()).toHaveLength(8);
    expect(screen.getByRole('radio', { name: 'Groceries' })).toBeChecked();
  });

  it('starts the next expense with a category that can be chosen', async () => {
    categories = change('Groceries', { isArchived: true });
    server.use(
      http.post('http://localhost:5050/api/budget/expenses', () =>
        HttpResponse.json({ expenseId: 'e9', revision: 1, created: true }, { status: 201 }),
      ),
    );
    renderAt('/budget/expenses?add=1');
    await chips();
    await userEvent.type(screen.getByLabelText(/^Amount/), '5');
    await userEvent.click(screen.getByRole('radio', { name: 'Health' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and add another' }));

    await waitFor(() => {
      expect(screen.getByLabelText(/^Amount/)).toHaveValue('');
    });
    expect(screen.getByRole('radio', { name: 'Housing' })).toBeChecked();
  });

  it('offers the built-in ones when the list does not answer', async () => {
    server.use(http.get(URL_, () => new Promise<never>(() => undefined)));
    renderAt('/budget/expenses?add=1');
    expect(await screen.findByRole('dialog')).toHaveTextContent('Loading');

    await waitFor(
      () => {
        expect(screen.getByRole('radio', { name: 'Groceries' })).toBeChecked();
      },
      { timeout: 4000 },
    );
  });

  describe('on what is recorded', () => {
    const snapshot = {
      amount: '10.00',
      occurredOn: '2026-10-01',
      fundingSource: 'HouseholdFunds',
      paidByPersonId: null,
      paidByDisplayName: null,
      addedByPersonId: 'me',
      addedByDisplayName: 'Alex',
      isVoided: false,
      shares: [],
    };
    const revision = (revisionNumber: number, category: string) => ({
      revisionNumber,
      operation: revisionNumber === 1 ? 'Create' : 'Update',
      actorPersonId: 'me',
      actorDisplayName: 'Alex',
      reason: null,
      createdAt: '2026-10-01T10:00:00Z',
      snapshot: {
        ...snapshot,
        category,
        merchant: null,
        lines: [{ category, amount: '10.00' }],
      },
    });
    const expense = {
      ...snapshot,
      id: 'e1',
      accountId: 'a1',
      category: GARDEN,
      description: null,
      merchant: null,
      lines: [{ category: GARDEN, amount: '10.00' }],
      revision: 2,
      createdAt: '2026-10-01T10:00:00Z',
      history: [revision(1, 'Health'), revision(2, GARDEN)],
    };

    beforeEach(() => {
      categories = change('Health', { name: 'Medicine' }).map((c) =>
        c.code === GARDEN ? { ...c, isArchived: true } : c,
      );
      server.use(
        http.get('http://localhost:5050/api/budget/expenses/e1', () => HttpResponse.json(expense)),
        http.get('http://localhost:5050/api/budget/expenses', () =>
          HttpResponse.json({
            items: [expense],
            totalCount: 1,
            page: 1,
            pageSize: 25,
            activeCount: 1,
            totalAmount: '10.00',
            yourShareAmount: null,
            dailyTotals: [],
          }),
        ),
        http.get('http://localhost:5050/api/budget/settlement', () =>
          HttpResponse.json({ currency: 'PLN', balances: [], isSettled: true, suggestions: [] }),
        ),
        http.get('http://localhost:5050/api/budget/summary', () =>
          HttpResponse.json({
            month: '2026-10',
            scope: 'Shared',
            currency: 'PLN',
            totalSpent: '15.00',
            envelopes: [],
            categories: [
              { category: GARDEN, spent: '10.00' },
              { category: 'Health', spent: '5.00' },
            ],
          }),
        ),
      );
    });

    it('names a renamed and an archived one in the list', async () => {
      renderAt('/budget/expenses');
      expect(await screen.findByRole('link', { name: /Garden/ })).toBeVisible();
    });

    it('names them on the overview', async () => {
      renderAt('/budget');
      const chart = await screen.findByText('Medicine');
      expect(chart).toBeVisible();
      expect(screen.getAllByText('Garden').length).toBeGreaterThan(0);
      expect(screen.queryByText('Health')).not.toBeInTheDocument();
    });

    it('names them in the details, the history and the correction form', async () => {
      renderAt('/budget/expenses/e1');
      const history = await screen.findByRole('region', { name: 'History' });
      await waitFor(() => {
        expect(history).toHaveTextContent('Medicine → Garden');
      });
      expect(
        screen.getAllByText('Garden').filter((element) => !history.contains(element)),
      ).not.toHaveLength(0);

      await userEvent.click(screen.getByRole('button', { name: 'Correct' }));
      expect(await chips()).toContain('Garden');
      expect(screen.getByRole('radio', { name: 'Garden' })).toBeChecked();
    });
  });

  it('filters by an archived category too, and ignores an unknown one in the address', async () => {
    categories = change(GARDEN, { isArchived: true });
    const { unmount } = renderAt(`/budget/expenses?category=${GARDEN}`);

    const filter = await screen.findByRole('combobox', { name: 'Category' });
    await waitFor(() => {
      expect(filter).toHaveValue(GARDEN);
    });
    expect(
      within(within(filter).getByRole('group', { name: 'Archived' })).getByRole('option'),
    ).toHaveTextContent('Garden');
    unmount();

    renderAt('/budget/expenses?category=ffffffffffffffffffffffffffffffff');
    const second = await screen.findByRole('combobox', { name: 'Category' });
    await waitFor(() => {
      expect(second).toHaveValue('');
    });
  });
});
