/**
 * What was eaten instead of a planned meal: shown on Today, day and week, kept when the dialog
 * is opened again, and never counted as planned (#973).
 */
import { dietPlannerModule } from '@modules/diet-planner';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';
import { TodayMeals } from '../components/dashboard/TodayMeals';
import { MealOverrideDialog } from '../components/diet-plans/MealOverrideDialog';

import Calendar from './Calendar';

import type { MealEntryDto } from '../api/hooks/useMeals';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

beforeAll(() => {
  initI18n([dietPlannerModule]);
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

function todayStr() {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

const planned: MealEntryDto = {
  id: 'meal-1',
  personId: 'person-1',
  personName: 'Me',
  date: todayStr(),
  mealSlotId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
  mealSlotName: 'Breakfast',
  mealSlotDefaultTime: '08:00:00',
  mealSlotSortOrder: 0,
  recipeId: 'recipe-1',
  recipeName: 'Oatmeal',
  servings: 1,
  notes: null,
  mealTime: null,
  sequenceOrder: null,
  createdAt: '2026-01-01T00:00:00Z',
  status: 'Planned',
  actualRecipe: null,
  actualProducts: [],
  calories: 300,
  protein: 10,
  carbs: 50,
  fat: 5,
  fiber: 4,
  recipeImage: null,
  recipeHidden: false,
  recipeDeleted: false,
  plannedCalories: 300,
};

const banana = {
  id: 'line-1',
  productId: 'product-1',
  productName: 'Banana',
  amount: 2,
  unit: 'piece',
  hidden: false,
};

const productsOnly: MealEntryDto = {
  ...planned,
  status: 'Modified',
  actualProducts: [banana],
  calories: 180,
};

const snack: MealEntryDto = {
  ...productsOnly,
  recipeId: null,
  recipeName: null,
  plannedCalories: 0,
};

const recipeAndProducts: MealEntryDto = {
  ...productsOnly,
  actualRecipe: { id: 'recipe-2', name: 'Soup', image: null, hidden: false },
};

const texts = {
  en: {
    banana: 'Banana (2 pcs)',
    planned: 'Planned: Oatmeal',
    footer: 'Planned for today: 300 kcal',
    override: 'Record what was actually eaten',
    menu: 'Actions for Oatmeal',
    snackMenu: 'Actions for Banana (2 pcs)',
    snackMark: 'Mark Banana (2 pcs) not eaten',
    servings: '1 serving',
    remove: 'Delete',
    hidden: 'Private product (2 pcs), Private product (100 g)',
    hiddenName: 'Private product',
    product: 'Product',
    row: 'Product',
    save: 'Save override',
  },
  pl: {
    banana: 'Banana (2 szt.)',
    planned: 'Zaplanowano: Oatmeal',
    footer: 'Zaplanowano na dziś: 300 kcal',
    override: 'Zapisz co naprawdę zjadłeś',
    menu: 'Akcje dla: Oatmeal',
    snackMenu: 'Akcje dla: Banana (2 szt.)',
    snackMark: 'Oznacz „Banana (2 szt.)” jako niezjedzony',
    servings: '1 porcja',
    remove: 'Usuń',
    hidden: 'Prywatny produkt (2 szt.), Prywatny produkt (100 g)',
    hiddenName: 'Prywatny produkt',
    product: 'Produkt',
    row: 'Produkt',
    save: 'Zapisz zmianę',
  },
} as const;

function renderCalendar(view: 'day' | 'week', meals: MealEntryDto[]) {
  server.use(http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json(meals)));
  const router = createMemoryRouter([{ path: '/calendar', element: <Calendar /> }], {
    initialEntries: [`/calendar?view=${view}&date=${todayStr()}`],
  });
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

function renderToday(meals: MealEntryDto[]) {
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          <MemoryRouter>
            <TodayMeals meals={meals} target={null} loading={false} onAddMeal={vi.fn()} />
          </MemoryRouter>
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

describe.each(['en', 'pl'] as const)('what was eaten instead (%s)', (language) => {
  const text = texts[language];

  beforeEach(async () => {
    await i18n.changeLanguage(language);
  });

  it('is named on Today, with the planned meal beside it', () => {
    renderToday([productsOnly]);

    expect(screen.getByRole('heading', { name: text.banana })).toBeInTheDocument();
    expect(screen.getByText(text.planned)).toBeInTheDocument();
  });

  it('does not count as planned for today', () => {
    renderToday([productsOnly]);

    expect(screen.getByText(text.footer)).toBeInTheDocument();
  });

  it('shows the amount as it was recorded, not rounded or converted', () => {
    const lines = [
      { ...banana, amount: 0.04, unit: 'kg' },
      { ...banana, id: 'line-2', productName: 'Rice', amount: 1234.567, unit: 'g' },
    ];
    renderToday([{ ...productsOnly, actualProducts: lines }]);

    const decimal = language === 'pl' ? ',' : '\\.';
    // The thousands are grouped with whatever space the preferences give.
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(
      new RegExp(`Banana \\(0${decimal}04 kg\\), Rice \\(1\\s?234${decimal}567 g\\)`),
    );
  });

  it.each(['day', 'week'] as const)('shows it as recorded in the %s view too', async (view) => {
    renderCalendar(view, [
      { ...productsOnly, actualProducts: [{ ...banana, amount: 0.04, unit: 'kg' }] },
    ]);

    const amount = language === 'pl' ? '0,04' : '0.04';
    expect(await screen.findByText(`Banana (${amount} kg)`)).toBeInTheDocument();
  });

  it('names a replacement recipe together with the products', () => {
    renderToday([recipeAndProducts]);

    expect(screen.getByRole('heading', { name: `Soup, ${text.banana}` })).toBeInTheDocument();
  });

  it('is named in the day view', async () => {
    renderCalendar('day', [productsOnly]);

    expect(await screen.findByText(text.banana)).toBeInTheDocument();
    expect(screen.getByText(text.planned)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Oatmeal' })).not.toBeInTheDocument();
  });

  it('shows the replacement recipe and the products in the day view', async () => {
    renderCalendar('day', [recipeAndProducts]);

    expect(await screen.findByRole('link', { name: 'Soup' })).toBeInTheDocument();
    expect(screen.getByText(text.banana)).toBeInTheDocument();
    expect(screen.getByText(text.planned)).toBeInTheDocument();
  });

  it('is named in the week view', async () => {
    renderCalendar('week', [productsOnly]);

    const chip = await screen.findByRole('button', { name: /Banana/ });
    expect(chip).toHaveTextContent(text.banana);
    expect(chip).not.toHaveTextContent('Oatmeal');
  });

  it('names a snack by its products on Today, without a planned meal', () => {
    renderToday([snack]);

    expect(screen.getByRole('heading', { name: text.banana })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: text.snackMark })).toBeInTheDocument();
    expect(screen.queryByText(/^(Planned|Zaplanowano): /)).not.toBeInTheDocument();
  });

  it('names a snack by its products in the day view and in its delete dialog', async () => {
    const user = userEvent.setup();
    renderCalendar('day', [snack]);

    await user.click(await screen.findByRole('button', { name: text.snackMenu }));
    expect(screen.queryByText(new RegExp(text.servings))).not.toBeInTheDocument();
    await user.click(await screen.findByRole('menuitem', { name: text.remove }));

    expect(await screen.findByRole('dialog')).toHaveTextContent(`"${text.banana}"`);
  });

  // What the server sends for another person's private products.
  const hidden = { ...banana, productName: 'Private product', hidden: true };
  const twoHidden: MealEntryDto = {
    ...productsOnly,
    actualProducts: [
      hidden,
      { ...hidden, id: 'line-2', productId: 'product-2', amount: 100, unit: 'g' },
    ],
  };

  it.each(['day', 'week'] as const)(
    "names another person's private products neutrally in the %s view",
    async (view) => {
      renderCalendar(view, [twoHidden]);

      expect(await screen.findByText(text.hidden)).toBeInTheDocument();
    },
  );

  it("keeps another person's private products apart and saves them unchanged", async () => {
    let sent: unknown;
    server.use(
      http.patch(`${BASE}/api/v1/meals/meal-1/override`, async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderCalendar('day', [twoHidden]);
    await userEvent.click(await screen.findByRole('button', { name: text.menu }));
    await userEvent.click(screen.getByRole('menuitem', { name: text.override }));

    const dialog = await screen.findByRole('dialog');
    for (const number of [1, 2]) {
      const group = within(dialog).getByRole('group', { name: `${text.row} ${String(number)}` });
      expect(within(group).getByRole('combobox', { name: text.product })).toHaveValue(
        text.hiddenName,
      );
    }
    await userEvent.click(within(dialog).getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(sent).toEqual({
        actualRecipeId: null,
        actualProducts: [
          { productId: 'product-1', amount: 2, unit: 'piece' },
          { productId: 'product-2', amount: 100, unit: 'g' },
        ],
      });
    });
  });

  it('says which of two hidden rows has an amount that is too large', async () => {
    renderCalendar('day', [twoHidden]);
    await userEvent.click(await screen.findByRole('button', { name: text.menu }));
    await userEvent.click(screen.getByRole('menuitem', { name: text.override }));
    const dialog = await screen.findByRole('dialog');
    const second = within(dialog).getByRole('group', { name: `${text.row} 2` });

    await userEvent.type(within(second).getByRole('spinbutton'), '000000');

    expect(
      within(dialog).getByText((content) => content.startsWith(`${text.row} 2: `)),
    ).toBeInTheDocument();
  });

  it.each(['day', 'week'] as const)(
    'is in the dialog when it is opened again from the %s view',
    async (view) => {
      renderCalendar(view, [recipeAndProducts]);

      await userEvent.click(
        await screen.findByRole('button', {
          name: view === 'day' ? text.menu.replace('Oatmeal', 'Soup') : /Soup/,
        }),
      );
      await userEvent.click(screen.getByRole('menuitem', { name: text.override }));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByDisplayValue('Soup')).toBeInTheDocument();
      expect(within(dialog).getByDisplayValue('Banana')).toBeInTheDocument();
    },
  );
});

describe('MealOverrideDialog with a saved entry', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  function renderDialog(meal: MealEntryDto, { onClose = vi.fn(), hold = Promise.resolve() } = {}) {
    const sent: unknown[] = [];
    server.use(
      http.get(`${BASE}/api/v1/recipes`, () => HttpResponse.json({ items: [] })),
      http.get(`${BASE}/api/v1/products`, ({ request }) => {
        const search = new URL(request.url).searchParams.get('Search')?.toLowerCase() ?? '';
        const items = [
          { id: 'product-1', name: 'Banana' },
          { id: 'product-2', name: 'Yogurt' },
        ].filter((p) => p.name.toLowerCase().includes(search));
        return HttpResponse.json({ items });
      }),
      http.patch(`${BASE}/api/v1/meals/meal-1/override`, async ({ request }) => {
        sent.push(await request.json());
        await hold;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <HouseholdWrapper>
          <ToastProvider>
            <MealOverrideDialog open onClose={onClose} meal={meal} />
          </ToastProvider>
        </HouseholdWrapper>
      </Wrapper>,
    );
    return sent;
  }

  const row = (number: number) => screen.getByRole('group', { name: `Product ${String(number)}` });

  it('saves the same entry again when nothing is changed', async () => {
    const sent = renderDialog(recipeAndProducts);

    expect(within(row(1)).getByRole('spinbutton', { name: 'Amount' })).toHaveValue(2);
    expect(within(row(1)).getByRole('combobox', { name: 'Unit' })).toHaveValue('piece');
    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    await waitFor(() => {
      expect(sent).toEqual([
        {
          actualRecipeId: 'recipe-2',
          actualProducts: [{ productId: 'product-1', amount: 2, unit: 'piece' }],
        },
      ]);
    });
  });

  it('stays open while it saves, whatever is pressed', async () => {
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const onClose = vi.fn();
    const sent = renderDialog(productsOnly, { onClose, hold });

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();

    release();
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
  });

  it('closes only once the saved entry has been read again', async () => {
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reads = 0;
    renderCalendar('day', [productsOnly]);
    const actions = await screen.findByRole('button', { name: 'Actions for Oatmeal' });
    server.use(
      http.get(`${BASE}/api/v1/meals`, async () => {
        reads += 1;
        await hold;
        return HttpResponse.json([recipeAndProducts]);
      }),
      http.patch(
        `${BASE}/api/v1/meals/meal-1/override`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    );

    await userEvent.click(actions);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Record what was actually eaten' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));
    await waitFor(() => {
      expect(reads).toBeGreaterThan(0);
    });
    // Long enough for the dialog to have closed, had it not waited.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    release();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Soup' })).toBeInTheDocument();
  });

  it('keeps a stored unit that is not in the list', () => {
    renderDialog({ ...productsOnly, actualProducts: [{ ...banana, unit: 'slice' }] });

    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('slice');
  });

  it('starts empty for a meal that was eaten as planned', () => {
    renderDialog({ ...planned, status: 'Done' });

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Replace with a different recipe' })).toHaveValue(
      '',
    );
  });

  it('suggests products for each row on its own, and says when none match', async () => {
    renderDialog(planned);
    const add = screen.getByRole('button', { name: 'Add product' });
    await userEvent.click(add);
    await userEvent.click(add);

    await userEvent.type(within(row(1)).getByRole('combobox', { name: 'Product' }), 'ban');
    expect(await within(row(1)).findByRole('option', { name: 'Banana' })).toBeInTheDocument();
    await userEvent.type(within(row(2)).getByRole('combobox', { name: 'Product' }), 'yog');
    expect(await within(row(2)).findByRole('option', { name: 'Yogurt' })).toBeInTheDocument();
    expect(within(row(2)).queryByRole('option', { name: 'Banana' })).not.toBeInTheDocument();

    await userEvent.type(within(row(2)).getByRole('combobox', { name: 'Product' }), 'zzz');
    expect(await within(row(2)).findByText('No products found')).toBeInTheDocument();
  });

  it('removes the row whose button is pressed', async () => {
    renderDialog({
      ...productsOnly,
      actualProducts: [
        banana,
        { ...banana, id: 'line-2', productId: 'product-2', productName: 'Yogurt' },
      ],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Remove product 1' }));

    expect(screen.getByRole('combobox', { name: 'Product' })).toHaveValue('Yogurt');
  });
});
