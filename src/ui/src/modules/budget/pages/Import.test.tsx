import { queryClient as appQueryClient } from '@shared/api/queryClient';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { focusManager, QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BudgetLayout } from '../components/BudgetLayout';
import { budgetModule } from '../index';
import { BUILT_IN_CATEGORIES } from '../lib/categories';

import ExpensesPage from './ExpensesPage';
import ImportPage from './ImportPage';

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
    { personId: 'bea', displayName: 'Bea', role: 'Adult', isManaged: false },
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

const BASE = 'http://localhost:5050';
const KEY = (c: string) => c.repeat(64);
const account = (id: string, name: string, visibility: string, owner: string | null = null) => ({
  id,
  name,
  visibility,
  ownerPersonId: owner,
  isArchived: false,
  revision: 1,
  createdAt: '2026-10-02T10:00:00Z',
});
const candidate = (key: string, description: string, status: string, extra = {}) => ({
  lineNumber: 1,
  sourceKey: KEY(key),
  occurredOn: '2026-10-18',
  amount: '12.50',
  description,
  merchantKey: description.toUpperCase(),
  suggestedCategory: null,
  status,
  kind: 'Expense',
  originalAmount: null,
  originalCurrency: null,
  matches: [],
  ...extra,
});
const match = {
  id: 'e1',
  accountId: 'a1',
  amount: '12.50',
  category: 'Groceries',
  lines: [{ category: 'Groceries', amount: '100.00' }],
  merchant: null,
  description: 'Bakery run',
  occurredOn: '2026-10-17',
  fundingSource: 'Individual',
  paidByPersonId: 'me',
  paidByDisplayName: 'Alex',
  addedByPersonId: 'me',
  addedByDisplayName: 'Alex',
  revision: 1,
  createdAt: '2026-10-17T10:00:00Z',
  isVoided: false,
  shares: [],
};
const preview = {
  profile: 'mbank',
  periodFrom: '2026-10-01',
  periodTo: '2026-10-31',
  accountId: 'a1',
  candidates: [
    candidate('a', 'Pharmacy', 'New', { suggestedCategory: 'Health' }),
    candidate('b', 'Bakery', 'PossibleDuplicate', { matches: [match] }),
    candidate('c', 'Fuel', 'AlreadyImported'),
  ],
  skipped: [
    {
      lineNumber: 9,
      occurredOn: '2026-10-05',
      amount: '3000.00',
      currency: 'PLN',
      description: 'Salary',
      reason: 'Incoming',
    },
  ],
  hasOperationTypes: true,
  issues: [],
};

const appDefaults = appQueryClient.getDefaultOptions();
let client: QueryClient;
let previewForms: string[];
let importBodies: { clientRequestId: string; accountId: string; rows: Record<string, unknown>[] }[];
let importResponse: () => Response;

function renderAt(path: string) {
  const Wrapper = createWrapper(client);
  return render(
    <Wrapper>
      <HouseholdStateContext value={{ ...household }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/budget" element={<BudgetLayout />}>
                <Route path="expenses" element={<ExpensesPage />} />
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
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  household.myRole = 'Owner';
  window.localStorage.clear();
  previewForms = [];
  importBodies = [];
  importResponse = () =>
    HttpResponse.json({ expenseIds: ['x1', 'x2'], created: true }, { status: 201 });
  server.use(
    http.get(`${BASE}/api/budget`, () => HttpResponse.json({ id: 'b1', currency: 'PLN' })),
    http.get(`${BASE}/api/budget/accounts`, () =>
      HttpResponse.json({
        items: [account('a1', 'Everyday', 'Household'), account('a2', 'Mine', 'Personal', 'me')],
        totalCount: 2,
        page: 1,
        pageSize: 100,
      }),
    ),
    http.get(`${BASE}/api/budget/expenses`, () =>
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
    http.post(`${BASE}/api/budget/imports/preview`, ({ request }) => {
      // Reading a jsdom File body never resolves under MSW, so only the encoding is checked here.
      previewForms.push(request.headers.get('content-type') ?? '');
      return HttpResponse.json(preview);
    }),
    http.post(`${BASE}/api/budget/imports`, async ({ request }) => {
      importBodies.push((await request.json()) as (typeof importBodies)[number]);
      return importResponse();
    }),
  );
});

async function previewStatement(envelope = 'Everyday · shared') {
  renderAt('/budget/import');
  const envelopeSelect = await screen.findByLabelText('Envelope');
  await screen.findByRole('option', { name: envelope });
  await userEvent.selectOptions(envelopeSelect, envelope);
  await userEvent.upload(
    screen.getByLabelText('Statement file'),
    new File(['csv'], 'statement.csv', { type: 'text/csv' }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
  return screen.findByRole('region', { name: 'Statement rows' });
}

describe('Import statement', () => {
  it('starts with the envelope used last', async () => {
    window.localStorage.setItem('home-system-budget-envelope:me', 'a2');
    renderAt('/budget/import');
    await screen.findByRole('option', { name: 'Mine · only you' });

    expect(screen.getByLabelText('Envelope')).toHaveValue('a2');
  });

  it('names an archived suggestion in its row, and offers it nowhere else', async () => {
    const garden = '019a0000000070008000000000000001';
    server.use(
      http.get(`${BASE}/api/budget/categories`, () =>
        HttpResponse.json([
          ...BUILT_IN_CATEGORIES,
          {
            code: garden,
            name: 'Garden',
            icon: 'leaf',
            colour: 'green',
            isArchived: true,
            revision: 2,
          },
        ]),
      ),
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          candidates: [candidate('a', 'Pharmacy', 'New', { suggestedCategory: garden })],
        }),
      ),
    );
    const review = await previewStatement();

    const named = await within(review).findAllByRole('option', { name: 'Garden' });
    expect(named).toHaveLength(1);
    expect(named[0]?.closest('select')).toHaveAccessibleName(/Pharmacy/);
    expect(named[0]?.closest('select')).toHaveValue(garden);
  });

  it.each([
    {
      language: 'en',
      texts: {
        envelope: 'Envelope',
        file: 'Statement file',
        preview: 'Preview',
        review: 'Statement rows',
        rowEnvelope: 'Envelope for Pharmacy, shared',
        groups: ['shared', 'only you', 'Sam, visible to adults'],
      },
      labels: ['Everyday · shared', 'Everyday · only you', 'Everyday · Sam, visible to adults'],
    },
    {
      language: 'pl',
      texts: {
        envelope: 'Koperta',
        file: 'Plik wyciągu',
        preview: 'Podgląd',
        review: 'Wiersze wyciągu',
        rowEnvelope: 'Koperta dla Pharmacy, wspólna',
        groups: ['wspólna', 'tylko Ty', 'Sam, widzą dorośli'],
      },
      labels: ['Everyday · wspólna', 'Everyday · tylko Ty', 'Everyday · Sam, widzą dorośli'],
    },
  ])(
    'tells envelopes of the same name apart by who sees them, for the statement and a row ($language)',
    async ({ language, texts, labels }) => {
      server.use(
        http.get(`${BASE}/api/budget/accounts`, () =>
          HttpResponse.json({
            items: [
              account('a1', 'Everyday', 'Household'),
              account('a2', 'Everyday', 'Personal', 'me'),
              account('a3', 'Everyday', 'Personal', 'kid'),
            ],
            totalCount: 3,
            page: 1,
            pageSize: 100,
          }),
        ),
      );
      const optionTexts = (select: HTMLElement) =>
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent);
      await i18n.changeLanguage(language);
      try {
        renderAt('/budget/import');
        const forStatement = await screen.findByRole('combobox', { name: texts.envelope });
        await waitFor(() => {
          expect(optionTexts(forStatement)).toEqual(labels);
        });

        await userEvent.upload(
          screen.getByLabelText(texts.file),
          new File(['csv'], 'statement.csv', { type: 'text/csv' }),
        );
        await userEvent.click(screen.getByRole('button', { name: texts.preview }));
        const review = await screen.findByRole('region', { name: texts.review });

        // A row's closed list shows the name alone, so the open one groups them by who sees them.
        const forRow = within(review).getByRole('combobox', { name: texts.rowEnvelope });
        expect(optionTexts(forRow)).toEqual(['Everyday', 'Everyday', 'Everyday']);
        expect(
          within(forRow)
            .getAllByRole('group')
            .map((g) => g.getAttribute('label')),
        ).toEqual(texts.groups);
      } finally {
        await i18n.changeLanguage('en');
      }
    },
  );

  it('explains that an envelope is needed when there is none', async () => {
    server.use(
      http.get(`${BASE}/api/budget/accounts`, () =>
        HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 100 }),
      ),
    );
    renderAt('/budget/import');

    expect(await screen.findByRole('link', { name: 'Go to envelopes' })).toBeVisible();
    expect(screen.queryByLabelText('Statement file')).not.toBeInTheDocument();
  });

  it('is reachable from the expense list for adults', async () => {
    renderAt('/budget/expenses');

    expect(await screen.findByRole('link', { name: 'Import statement' })).toHaveAttribute(
      'href',
      '/budget/import',
    );
  });

  it('uploads the file for the chosen envelope and shows new, duplicate and skipped rows', async () => {
    const review = await previewStatement();

    expect(previewForms[0]).toMatch(/^multipart\/form-data; boundary=/);
    expect(within(review).getByRole('checkbox', { name: 'Import Pharmacy' })).toBeChecked();
    const duplicate = within(review).getByRole('checkbox', { name: 'Import Bakery' });
    expect(duplicate).not.toBeChecked();
    expect(duplicate).toBeEnabled();
    expect(within(review).getByText(/Looks like Bakery run/)).toBeInTheDocument();
    expect(within(review).getByRole('checkbox', { name: 'Import Fuel' })).toBeDisabled();
    expect(within(review).getByRole('combobox', { name: 'Category for Pharmacy' })).toHaveValue(
      'Health',
    );
    expect(within(review).getByText('1 row skipped')).toBeInTheDocument();
  });

  it('keeps a skipped row amount on the line of its currency', async () => {
    const review = await previewStatement();

    // Read raw: the text matchers would turn the no-break space into a plain one.
    const row = within(review).getByText(/Salary/);
    expect(row.textContent).toMatch(/000\.00\u00a0PLN —/);
  });

  it('offers a row that was voided earlier without ticking it', async () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          candidates: [candidate('a', 'Pharmacy', 'VoidedEarlier')],
        }),
      ),
    );
    const review = await previewStatement();

    const tick = within(review).getByRole('checkbox', { name: 'Import Pharmacy' });
    expect(tick).toBeEnabled();
    expect(tick).not.toBeChecked();
    expect(within(review).getByText('Voided earlier')).toBeInTheDocument();
  });

  it('sends only the selected rows with their edits and shows the result', async () => {
    const review = await previewStatement();
    const [pharmacy, bakery] = within(review).getAllByRole('listitem');
    if (!pharmacy || !bakery) throw new Error('rows missing');

    await userEvent.click(within(bakery).getByRole('checkbox'));
    await userEvent.selectOptions(
      within(bakery).getByRole('combobox', { name: /Category/ }),
      'Groceries',
    );
    const description = within(pharmacy).getByRole('textbox');
    await userEvent.clear(description);
    await userEvent.type(description, 'Vitamins');
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    expect(await screen.findByText('2 expenses imported')).toBeInTheDocument();
    expect(importBodies[0]?.accountId).toBe('a1');
    expect(importBodies[0]?.rows).toEqual([
      expect.objectContaining({
        sourceKey: KEY('a'),
        description: 'Vitamins',
        category: 'Health',
        merchantKey: 'PHARMACY',
        fundingSource: 'Individual',
        paidByPersonId: 'me',
        participantIds: ['me', 'bea'],
      }),
      expect.objectContaining({
        sourceKey: KEY('b'),
        category: 'Groceries',
        merchantKey: 'BAKERY',
      }),
    ]);
    expect(screen.getByRole('link', { name: 'View expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?month=2026-10',
    );
  });

  it('does not teach a merchant an untouched default category', async () => {
    await previewStatement();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Import Bakery' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    await screen.findByText('2 expenses imported');
    expect(importBodies[0]?.rows[1]).not.toHaveProperty('merchantKey');
  });

  it('imports into a personal envelope without funding, payer or split', async () => {
    await previewStatement('Mine · only you');

    expect(screen.queryByLabelText('Paid from')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 expense' }));

    await screen.findByText('2 expenses imported');
    expect(importBodies[0]?.rows[0]).toMatchObject({
      fundingSource: null,
      paidByPersonId: null,
      participantIds: null,
    });
    expect(screen.getByRole('link', { name: 'View expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?scope=personal&month=2026-10',
    );
  });

  it('sends a row to its own envelope, without a split when that one is personal', async () => {
    const review = await previewStatement();
    await userEvent.click(within(review).getByRole('checkbox', { name: 'Import Bakery' }));
    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: /^Envelope for Pharmacy,/ }),
      'a2',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    await screen.findByText('2 expenses imported');
    const [pharmacy, bakery] = importBodies[0]?.rows ?? [];
    expect(pharmacy).toMatchObject({ accountId: 'a2', fundingSource: null, participantIds: null });
    // The Health suggestion was learned from shared imports; keeping it teaches the private scope nothing.
    expect(pharmacy).not.toHaveProperty('merchantKey');
    expect(bakery).not.toHaveProperty('accountId');
    expect(bakery).toMatchObject({ fundingSource: 'Individual', participantIds: ['me', 'bea'] });
  });

  it('links to every list the imported rows went to', async () => {
    const review = await previewStatement();
    await userEvent.click(within(review).getByRole('checkbox', { name: 'Import Bakery' }));
    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: /^Envelope for Pharmacy,/ }),
      'a2',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    expect(await screen.findByRole('link', { name: 'View shared expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?month=2026-10',
    );
    expect(screen.getByRole('link', { name: 'View your personal expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?scope=personal&month=2026-10',
    );
    expect(screen.queryByRole('link', { name: 'View expenses' })).not.toBeInTheDocument();
  });

  it('opens the latest imported month when the rows span several', async () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          candidates: [
            candidate('a', 'Pharmacy', 'New', { occurredOn: '2026-09-30' }),
            candidate('b', 'Bakery', 'New', { occurredOn: '2026-08-02' }),
          ],
        }),
      ),
    );
    await previewStatement();
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    expect(await screen.findByRole('link', { name: 'View expenses' })).toHaveAttribute(
      'href',
      '/budget/expenses?month=2026-09',
    );
  });

  it('asks who paid once a row of a personal import goes to a shared envelope', async () => {
    const review = await previewStatement('Mine · only you');
    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: /^Envelope for Pharmacy,/ }),
      'a1',
    );

    expect(screen.getByLabelText('Paid from')).toBeInTheDocument();
  });

  it('says that the permission is missing when the import is refused', async () => {
    importResponse = () => new HttpResponse(null, { status: 403 });
    await previewStatement();
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 expense' }));

    expect(await screen.findByText('You do not have permission to do this.')).toBeVisible();
  });

  const withSpecialRows = () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          candidates: [
            candidate('a', 'Pharmacy', 'New'),
            candidate('d', 'Cash machine', 'New', { kind: 'Cash', merchantKey: null }),
            candidate('e', '12.00 GBP — Cafe', 'New', {
              amount: null,
              originalAmount: '12.00',
              originalCurrency: 'GBP',
            }),
          ],
        }),
      ),
    );
  };

  it('leaves cash and foreign rows for the person to tick, also after "Select all shown"', async () => {
    withSpecialRows();
    const review = await previewStatement();
    const cash = within(review).getByRole('checkbox', { name: 'Import Cash machine' });
    const foreign = within(review).getByRole('checkbox', { name: 'Import 12.00 GBP — Cafe' });
    const pharmacy = within(review).getByRole('checkbox', { name: 'Import Pharmacy' });

    expect(within(review).getByText(/otherwise that money counts twice/)).toBeInTheDocument();
    expect(pharmacy).toBeChecked();
    await userEvent.click(within(review).getByRole('button', { name: 'Unselect all shown' }));
    await userEvent.click(within(review).getByRole('button', { name: 'Select all shown' }));

    expect(pharmacy).toBeChecked();
    expect(cash).not.toBeChecked();
    expect(cash).toBeEnabled();
    expect(foreign).not.toBeChecked();
    expect(foreign).toBeDisabled();

    // Also once it could be ticked.
    await userEvent.type(within(review).getByLabelText(/Amount in PLN/), '61,40');
    await waitFor(() => {
      expect(foreign).toBeEnabled();
    });
    await userEvent.click(within(review).getByRole('button', { name: 'Unselect all shown' }));
    await userEvent.click(within(review).getByRole('button', { name: 'Select all shown' }));
    expect(pharmacy).toBeChecked();
    expect(foreign).not.toBeChecked();
  });

  it('says why an amount is refused, at the field', async () => {
    withSpecialRows();
    const review = await previewStatement();
    const amount = within(review).getByLabelText(/Amount in PLN/);
    expect(amount).toHaveAccessibleDescription(/Enter the amount/);

    await userEvent.type(amount, '61,4x');

    await waitFor(() => {
      expect(amount).toBeInvalid();
    });
    expect(amount).toHaveAccessibleDescription(/positive amount/);
    expect(within(review).getByRole('checkbox', { name: /12.00 GBP/ })).toBeDisabled();
  });

  it('holds the tick of a foreign row until its amount is checked, and checks again on a new preview', async () => {
    withSpecialRows();
    const asked: (string | null)[] = [];
    let found: unknown[] = [];
    let answer: () => void = vi.fn();
    server.use(
      http.get(`${BASE}/api/budget/expenses`, async ({ request }) => {
        asked.push(new URL(request.url).searchParams.get('amount'));
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return HttpResponse.json({ items: found, totalCount: found.length, page: 1, pageSize: 1 });
      }),
    );
    const review = await previewStatement();
    const foreign = () => screen.getByRole('checkbox', { name: 'Import 12.00 GBP — Cafe' });

    await userEvent.type(within(review).getByLabelText(/Amount in PLN/), '61,40');
    await waitFor(() => {
      expect(asked).toEqual(['61.40']); // not once per keystroke
    });
    expect(foreign()).toBeDisabled();
    expect(within(review).getByText('Checking for similar expenses…')).toBeInTheDocument();
    answer();
    await waitFor(() => {
      expect(foreign()).toBeEnabled();
    });
    await userEvent.click(foreign());
    expect(foreign()).toBeChecked();

    // Somebody entered the same expense by hand in the meantime.
    found = [match];
    await userEvent.click(screen.getByRole('button', { name: 'Preview again' }));
    await waitFor(() => {
      expect(asked).toHaveLength(2);
    });
    answer();
    expect(await screen.findByText(/Looks like Bakery run/)).toBeInTheDocument();
    expect(foreign()).not.toBeChecked();
    expect(foreign()).toBeEnabled();
  });

  it("says that a repeated check failed, with the app's own query client", async () => {
    // It keeps the data of a failed background refetch and calls that a success.
    client = appQueryClient;
    client.clear();
    client.setDefaultOptions({ queries: { ...appDefaults.queries, retry: false } });
    try {
      withSpecialRows();
      let failing = false;
      server.use(
        http.get(`${BASE}/api/budget/expenses`, () =>
          failing
            ? new HttpResponse(null, { status: 500 })
            : HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 1 }),
        ),
      );
      const review = await previewStatement();
      const foreign = () => screen.getByRole('checkbox', { name: 'Import 12.00 GBP — Cafe' });
      await userEvent.type(within(review).getByLabelText(/Amount in PLN/), '61,40');
      await waitFor(() => {
        expect(foreign()).toBeEnabled();
      });

      failing = true;
      await userEvent.click(screen.getByRole('button', { name: 'Preview again' }));

      expect(
        await screen.findByText('Could not check whether this expense is already on your list.'),
      ).toBeInTheDocument();
      // A check that cannot be made does not block the import.
      expect(foreign()).toBeEnabled();
      expect(foreign()).not.toBeChecked();
    } finally {
      client.clear();
      client.setDefaultOptions(appDefaults);
    }
  });

  it('says so when the check of an amount that was checked before fails', async () => {
    // It keeps the data of a failed background refetch and calls that a success.
    client = appQueryClient;
    client.clear();
    client.setDefaultOptions({ queries: { ...appDefaults.queries, retry: false } });
    try {
      withSpecialRows();
      let failing = false;
      server.use(
        http.get(`${BASE}/api/budget/expenses`, () =>
          failing
            ? new HttpResponse(null, { status: 500 })
            : HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 1 }),
        ),
      );
      const review = await previewStatement();
      const foreign = () => screen.getByRole('checkbox', { name: 'Import 12.00 GBP — Cafe' });
      await userEvent.type(within(review).getByLabelText(/Amount in PLN/), '61,40');
      await waitFor(() => {
        expect(foreign()).toBeEnabled();
      });
      const retype = async (text: string) => {
        await userEvent.clear(within(review).getByLabelText(/Amount in PLN/));
        await userEvent.type(within(review).getByLabelText(/Amount in PLN/), text);
      };
      await retype('70');
      await waitFor(() => {
        expect(foreign()).toBeEnabled();
      });

      failing = true;
      await retype('61,40');

      const failed = 'Could not check whether this expense is already on your list.';
      expect(await screen.findByText(failed)).toBeInTheDocument();

      // The next check that is made takes the message away.
      failing = false;
      for (const text of ['70', '61,40']) {
        await retype(text);
        await waitFor(() => {
          expect(foreign()).toBeEnabled();
        });
        expect(screen.queryByText(failed)).not.toBeInTheDocument();
      }
    } finally {
      client.clear();
      client.setDefaultOptions(appDefaults);
    }
  });

  it('still shows a duplicate found before when the check is repeated on focus and fails', async () => {
    client = appQueryClient;
    client.clear();
    client.setDefaultOptions({ queries: { ...appDefaults.queries, retry: false, staleTime: 0 } });
    try {
      withSpecialRows();
      let failing = false;
      server.use(
        http.get(`${BASE}/api/budget/expenses`, () =>
          failing
            ? new HttpResponse(null, { status: 500 })
            : HttpResponse.json({ items: [match], totalCount: 1, page: 1, pageSize: 1 }),
        ),
      );
      const review = await previewStatement();
      const amount = within(review).getByLabelText(/Amount in PLN/);
      await userEvent.type(amount, '61,40');
      expect(await screen.findByText(/^Looks like Bakery run/)).toBeInTheDocument();

      failing = true;
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });

      await waitFor(() => {
        expect(amount).toHaveAccessibleDescription(
          /^Could not check whether this expense is already on your list\. Looks like Bakery run/,
        );
      });
    } finally {
      focusManager.setFocused(undefined);
      client.clear();
      client.setDefaultOptions(appDefaults);
    }
  });

  it('keeps saying why an amount is refused while it is being corrected', async () => {
    withSpecialRows();
    const review = await previewStatement();
    const amount = within(review).getByLabelText(/Amount in PLN/);
    await userEvent.type(amount, '-1');
    await waitFor(() => {
      expect(amount).toHaveAccessibleDescription(/positive amount/);
    });

    await userEvent.type(amount, '2');

    expect(amount).toHaveAccessibleDescription(/positive amount/);
  });

  it('imports a foreign row with the amount the person entered, after checking it for a duplicate', async () => {
    withSpecialRows();
    const asked: URLSearchParams[] = [];
    server.use(
      http.get(`${BASE}/api/budget/expenses`, ({ request }) => {
        const query = new URL(request.url).searchParams;
        asked.push(query);
        return HttpResponse.json({
          items: query.get('amount') === '61.40' ? [match] : [],
          totalCount: 0,
          page: 1,
          pageSize: 1,
        });
      }),
    );
    const review = await previewStatement();
    const amount = within(review).getByLabelText('Amount in PLN for 12.00 GBP — Cafe');

    await userEvent.type(amount, '61,40');
    expect(await within(review).findByText(/Looks like Bakery run/)).toBeInTheDocument();
    expect(Object.fromEntries(asked.at(-1) ?? [])).toMatchObject({
      amount: '61.40',
      from: '2026-10-16',
      to: '2026-10-20',
    });

    await userEvent.click(
      within(review).getByRole('checkbox', { name: 'Import 12.00 GBP — Cafe' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));
    await waitFor(() => {
      expect(importBodies).toHaveLength(1);
    });
    expect(importBodies[0]?.rows[1]).toMatchObject({
      sourceKey: KEY('e'),
      amount: '61.40',
      description: '12.00 GBP — Cafe',
    });
  });

  it('says when the bank gives no types, so cash and own transfers look like payments', async () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({ ...preview, hasOperationTypes: false }),
      ),
    );
    const review = await previewStatement();

    expect(within(review).getByText(/cannot be recognised on this bank/)).toBeInTheDocument();
  });

  it('shows a rejected row under that row and writes nothing', async () => {
    importResponse = () =>
      HttpResponse.json(
        { status: 422, detail: 'Rows[0]: Participants must be current owners or adults.' },
        { status: 422 },
      );
    const review = await previewStatement();
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 expense' }));

    const pharmacy = within(review).getAllByRole('listitem')[0];
    if (!pharmacy) throw new Error('row missing');
    expect(
      await within(pharmacy).findByText('Participants must be current owners or adults.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Some rows were rejected/)).toBeInTheDocument();
  });

  it('on a conflict offers a fresh preview that keeps the edits', async () => {
    importResponse = () => HttpResponse.json({ status: 409 }, { status: 409 });
    const review = await previewStatement();
    const description = within(review).getAllByRole('textbox')[0];
    if (!description) throw new Error('row missing');
    await userEvent.clear(description);
    await userEvent.type(description, 'Vitamins');
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 expense' }));

    await screen.findByText(/imported since the preview/);
    // The form's own button and the banner's both re-run the preview; use the banner's.
    const again = screen.getAllByRole('button', { name: 'Preview again' }).at(-1);
    if (!again) throw new Error('no retry');
    await userEvent.click(again);

    expect(previewForms).toHaveLength(2);
    expect(await screen.findByDisplayValue('Vitamins')).toBeInTheDocument();
  });

  it("keeps the edits when the form's Preview again re-reads the same file", async () => {
    const review = await previewStatement();
    const description = within(review).getAllByRole('textbox')[0];
    if (!description) throw new Error('row missing');
    await userEvent.clear(description);
    await userEvent.type(description, 'Vitamins');

    await userEvent.click(screen.getByRole('button', { name: 'Preview again' }));

    await waitFor(() => {
      expect(previewForms).toHaveLength(2);
    });
    expect(await screen.findByDisplayValue('Vitamins')).toBeInTheDocument();
  });

  it('names the chosen file in the language of the app', async () => {
    renderAt('/budget/import');
    const input = await screen.findByLabelText('Statement file');
    expect(screen.getByText('Choose file')).toBeInTheDocument();
    expect(screen.getByText('No file chosen')).toBeInTheDocument();

    await userEvent.upload(input, new File(['csv'], 'october.csv', { type: 'text/csv' }));

    expect(screen.getByText('october.csv')).toBeInTheDocument();
    expect(screen.queryByText('No file chosen')).not.toBeInTheDocument();
  });

  it('marks a file that is too large as wrong', async () => {
    renderAt('/budget/import');
    const input = await screen.findByLabelText('Statement file');

    await userEvent.upload(
      input,
      new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.csv', { type: 'text/csv' }),
    );

    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('This file is larger than 2 MiB.');
  });

  it('explains a file the server cannot read', async () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({ status: 422, detail: 'Unrecognised format.' }, { status: 422 }),
      ),
    );
    renderAt('/budget/import');
    await screen.findByRole('option', { name: 'Everyday · shared' });
    await userEvent.upload(
      screen.getByLabelText('Statement file'),
      new File(['x'], 'other.csv', { type: 'text/csv' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/not a statement we can read/);
  });

  it('names the row limit before anything is uploaded', async () => {
    renderAt('/budget/import');

    expect(await screen.findByLabelText('Statement file')).toHaveAccessibleDescription(
      /up to 2 MiB and 1\s000 rows/,
    );
  });

  async function previewRefused(body: Record<string, unknown>) {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({ status: 422, ...body }, { status: 422 }),
      ),
    );
    renderAt('/budget/import');
    await screen.findByRole('option', { name: 'Everyday · shared' });
    await userEvent.upload(
      screen.getByLabelText('Statement file'),
      new File(['x'], 'long.csv', { type: 'text/csv' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    return screen.findByRole('alert');
  }

  it('says how many rows a too long file has, and the limit', async () => {
    const alert = await previewRefused({
      code: 'budget.statement_too_many_rows',
      rowCount: 1001,
      maxRows: 1000,
    });

    expect(alert).toHaveTextContent(
      /This file has 1\s001 rows\. One file can have at most 1\s000\. Export a shorter date range\./,
    );
    expect(alert).not.toHaveTextContent(/not a statement we can read/);
  });

  it('drops the refusal once another file is chosen', async () => {
    await previewRefused({
      code: 'budget.statement_too_many_rows',
      rowCount: 1001,
      maxRows: 1000,
    });

    await userEvent.upload(
      screen.getByLabelText('Statement file'),
      new File(['y'], 'short.csv', { type: 'text/csv' }),
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says why lines could not be read, grouped by reason', async () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          issues: [
            { lineNumber: 4, code: 'InvalidDate' },
            { lineNumber: 5, code: 'InvalidDate' },
            { lineNumber: 6, code: 'InvalidDate' },
            { lineNumber: 9, code: 'InvalidDate' },
            { lineNumber: 7, code: 'InvalidAmount' },
            { lineNumber: 8, code: 'MissingColumn' },
            { lineNumber: 11, code: 'ExcessPrecision' },
          ],
        }),
      ),
    );
    const review = await previewStatement();

    expect(
      within(review).getByText('7 rows could not be read and are not shown.'),
    ).toBeInTheDocument();
    for (const text of [
      'The date cannot be read: lines 4–6, 9',
      'The amount cannot be read: line 7',
      'A column is missing: line 8',
      'The amount has more than two decimal places: line 11',
    ])
      expect(within(review).getByText(text)).toBeInTheDocument();
  });

  it('folds away a long run of unreadable lines', async () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          issues: Array.from({ length: 30 }, (_, i) => ({
            lineNumber: 2 * i + 1,
            code: 'InvalidDate',
          })),
        }),
      ),
    );
    const review = await previewStatement();

    const summary = within(review).getByText('The date cannot be read: 30 lines');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    expect(within(review).getByText(/^1, 3, 5, .*59$/)).toBeInTheDocument();
  });

  const bar = (review: HTMLElement) => within(review).getByRole('group', { name: 'Selected rows' });

  it('counts and adds up the selected rows beside the only Import button', async () => {
    const review = await previewStatement();

    expect(bar(review)).toHaveTextContent('1 row selected');
    expect(bar(review)).toHaveTextContent('12.50 PLN');
    await userEvent.click(within(review).getByRole('checkbox', { name: 'Import Bakery' }));

    expect(bar(review)).toHaveTextContent('2 rows selected');
    expect(bar(review)).toHaveTextContent('25.00 PLN');
    // Announced once the ticking pauses, from a region of its own.
    await waitFor(
      () => {
        expect(within(bar(review)).getByRole('status')).toHaveTextContent('2 rows selected');
      },
      { timeout: 2000 },
    );
    expect(screen.getAllByRole('button', { name: /^Import \d/ })).toEqual([
      within(bar(review)).getByRole('button', { name: 'Import 2 expenses' }),
    ]);
  });

  const shownRows = (review: HTMLElement) =>
    within(review)
      .queryAllByRole('checkbox')
      .map((c) => c.getAttribute('aria-label'));

  it('filters the rows to new ones or duplicates, and says what stays selected out of sight', async () => {
    const review = await previewStatement();

    await userEvent.click(within(review).getByRole('radio', { name: 'Duplicates (2)' }));
    expect(shownRows(review)).toEqual(['Import Bakery', 'Import Fuel']);
    expect(bar(review)).toHaveTextContent('1 row selected');
    expect(bar(review)).toHaveTextContent('1 of them is hidden by the filter');

    await userEvent.click(within(review).getByRole('radio', { name: 'New (1)' }));
    expect(shownRows(review)).toEqual(['Import Pharmacy']);
    expect(bar(review)).not.toHaveTextContent('hidden by the filter');

    await userEvent.click(within(review).getByRole('radio', { name: 'All (3)' }));
    expect(shownRows(review)).toHaveLength(3);
  });

  const withVoided = () => {
    server.use(
      http.post(`${BASE}/api/budget/imports/preview`, () =>
        HttpResponse.json({
          ...preview,
          candidates: [...preview.candidates, candidate('d', 'Cinema', 'VoidedEarlier')],
        }),
      ),
    );
  };

  it.each([
    { filter: 'All (4)', ticked: ['Pharmacy'] },
    { filter: 'New (1)', ticked: ['Pharmacy'] },
    { filter: 'Duplicates (3)', ticked: ['Bakery', 'Cinema'] },
  ])('selects what "$filter" is there to select, and unselects all it shows', async (c) => {
    withVoided();
    const review = await previewStatement();
    const ticked = () =>
      within(review)
        .queryAllByRole<HTMLInputElement>('checkbox')
        .filter((box) => box.checked)
        .map((box) => box.getAttribute('aria-label')?.replace('Import ', ''));
    await userEvent.click(within(review).getByRole('radio', { name: c.filter }));
    const all = within(review).getByRole('button', { name: 'Select all shown' });
    const none = within(review).getByRole('button', { name: 'Unselect all shown' });

    await userEvent.click(none);
    if (c.ticked.includes('Pharmacy')) expect(ticked()).toEqual([]);
    expect(all).toHaveAttribute('aria-disabled', String(c.ticked.length === 0));
    await userEvent.click(all);

    expect(ticked()).toEqual(c.ticked);
    // Nothing is left for it to tick, whatever else is unticked.
    expect(all).toHaveAttribute('aria-disabled', 'true');
    expect(none).toHaveAttribute('aria-disabled', 'false');
  });

  it('leaves a duplicate the person ticked alone when selecting all, and clears it on unselect', async () => {
    const review = await previewStatement();
    const box = (name: string) => within(review).getByRole('checkbox', { name: `Import ${name}` });
    await userEvent.click(box('Bakery'));
    await userEvent.click(box('Pharmacy'));

    await userEvent.click(within(review).getByRole('button', { name: 'Select all shown' }));
    expect(box('Pharmacy')).toBeChecked();
    expect(box('Bakery')).toBeChecked();

    await userEvent.click(within(review).getByRole('button', { name: 'Unselect all shown' }));
    expect(box('Pharmacy')).not.toBeChecked();
    expect(box('Bakery')).not.toBeChecked();
  });

  it('selects only new rows under "Rejected", a refused duplicate left as it was', async () => {
    importResponse = () =>
      HttpResponse.json(
        {
          status: 400,
          errors: { 'Rows[0].Amount': ['Refused.'], 'Rows[1].Amount': ['Refused.'] },
        },
        { status: 400 },
      );
    const review = await previewStatement();
    const box = (name: string) => within(review).getByRole('checkbox', { name: `Import ${name}` });
    await userEvent.click(box('Bakery'));
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));
    expect(await within(review).findByRole('radio', { name: 'Rejected (2)' })).toBeChecked();
    await userEvent.click(within(review).getByRole('button', { name: 'Unselect all shown' }));

    await userEvent.click(within(review).getByRole('button', { name: 'Select all shown' }));

    expect(box('Pharmacy')).toBeChecked();
    expect(box('Bakery')).not.toBeChecked();
  });

  const warnsOnLeave = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('warns before the page is left once rows were changed together, until they are imported', async () => {
    const review = await previewStatement();
    expect(warnsOnLeave()).toBe(false);

    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: 'Category for the selected rows' }),
      'Leisure',
    );
    await userEvent.click(within(review).getByRole('button', { name: 'Apply to 1 row' }));
    expect(warnsOnLeave()).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Preview again' }));
    await waitFor(() => {
      expect(previewForms).toHaveLength(2);
    });
    expect(warnsOnLeave()).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Import 1 expense' }));
    await screen.findByText('2 expenses imported');
    expect(warnsOnLeave()).toBe(false);
  });

  it('lets the keyboard jump from the top of the rows to the bar', async () => {
    const review = await previewStatement();

    await userEvent.click(
      within(review).getByRole('button', { name: 'Skip to the Import button' }),
    );
    expect(bar(review)).toHaveFocus();
    await userEvent.tab();

    expect(within(review).getByRole('button', { name: 'Import 1 expense' })).toHaveFocus();
  });

  it('brings the review into view once it has loaded, each time', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const review = await previewStatement();

    expect(scrolled).toHaveBeenCalledWith({ block: 'start' });
    expect(within(review).getByText(/mbank statement/)).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Preview again' }));
    await waitFor(() => {
      expect(scrolled).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps the focus on a button that has just done all it could', async () => {
    const review = await previewStatement();
    const all = within(review).getByRole('button', { name: 'Select all shown' });
    await userEvent.click(within(review).getByRole('button', { name: 'Unselect all shown' }));

    await userEvent.click(all);

    expect(all).toHaveAttribute('aria-disabled', 'true');
    expect(all).toHaveFocus();
  });

  it('changes the category of the selected shown rows as a choice of the person', async () => {
    const review = await previewStatement();
    await userEvent.click(within(review).getByRole('checkbox', { name: 'Import Bakery' }));
    await userEvent.click(within(review).getByRole('radio', { name: 'Duplicates (2)' }));
    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: 'Category for the selected rows' }),
      'Leisure',
    );
    await userEvent.click(within(review).getByRole('button', { name: 'Apply to 1 row' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    await screen.findByText('2 expenses imported');
    const [pharmacy, bakery] = importBodies[0]?.rows ?? [];
    // Hidden by the filter, so left as it was.
    expect(pharmacy).toMatchObject({ category: 'Health' });
    expect(bakery).toMatchObject({ category: 'Leisure', merchantKey: 'BAKERY' });
  });

  it('shows the rejected rows although the filter had hidden them', async () => {
    importResponse = () =>
      HttpResponse.json(
        { status: 422, detail: 'Rows[1]: Participants must be current owners or adults.' },
        { status: 422 },
      );
    const review = await previewStatement();
    await userEvent.click(within(review).getByRole('checkbox', { name: 'Import Bakery' }));
    await userEvent.click(within(review).getByRole('radio', { name: 'New (1)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 expenses' }));

    expect(await within(review).findByRole('radio', { name: 'Rejected (1)' })).toBeChecked();
    expect(shownRows(review)).toEqual(['Import Bakery']);
    expect(
      within(review).getByText('Participants must be current owners or adults.'),
    ).toBeInTheDocument();
    // The refusal is brought to the person, who pressed Import at the bottom of a long page.
    expect(
      within(review)
        .getByText(/Some rows were rejected/)
        .closest('[tabindex]'),
    ).toHaveFocus();
  });

  it('keeps who sees the envelope readable beside the closed lists', async () => {
    const review = await previewStatement('Mine · only you');

    const form = screen.getByRole('form', { name: 'Import bank statement' });
    expect(within(form).getByText('only you')).toBeInTheDocument();
    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: /^Envelope for Pharmacy,/ }),
      'a1',
    );
    const pharmacy = within(review).getAllByRole('listitem')[0];
    if (!pharmacy) throw new Error('row missing');
    expect(within(pharmacy).getByText('shared')).toBeInTheDocument();
    expect(within(pharmacy).getByRole('combobox', { name: /^Envelope for/ })).toHaveDisplayValue(
      'Everyday',
    );
    expect(
      within(pharmacy).getByRole('combobox', { name: 'Envelope for Pharmacy, shared' }),
    ).toBeInTheDocument();
  });
});
