/** A snack: products eaten without a planned meal, added and changed from Today and the day view (#1273). */
import { dietPlannerModule } from '@modules/diet-planner';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays, format } from 'date-fns';
import { delay, http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';
import Dashboard from './Dashboard';

import type { MealEntryDto } from '../api/hooks/useMeals';
import type { HouseholdMember } from '@modules/household';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const day = (offset: number) => format(addDays(new Date(), offset), 'yyyy-MM-dd');

// Breakfast has begun and dinner has not, at any time of the day but its last minute.
const slots = [
  { id: 'breakfast', name: 'Breakfast', defaultTime: '00:00:00', sortOrder: 0 },
  { id: 'dinner', name: 'Dinner', defaultTime: '23:59:00', sortOrder: 1 },
];

const snack: MealEntryDto = {
  id: 'snack-1',
  personId: 'person-1',
  personName: 'Me',
  date: day(0),
  mealSlotId: 'breakfast',
  mealSlotName: 'Breakfast',
  mealSlotDefaultTime: '00:00:00',
  mealSlotSortOrder: 0,
  recipeId: null,
  recipeName: null,
  servings: 1,
  notes: 'after a run',
  mealTime: '10:30:00',
  sequenceOrder: null,
  createdAt: '2026-01-01T00:00:00Z',
  status: 'Modified',
  actualRecipe: null,
  actualProducts: [
    {
      id: 'line-1',
      productId: 'banana',
      productName: 'Banana',
      amount: 2,
      unit: 'piece',
      hidden: false,
    },
  ],
  calories: 180,
  protein: 2,
  carbs: 40,
  fat: 1,
  fiber: 5,
  recipeImage: null,
  recipeHidden: false,
  recipeDeleted: false,
  recipeAvailable: false,
  plannedCalories: 0,
};

const planned: MealEntryDto = {
  ...snack,
  id: 'meal-1',
  mealSlotId: 'dinner',
  mealSlotName: 'Dinner',
  mealSlotDefaultTime: '23:59:00',
  recipeId: 'recipe-1',
  recipeName: 'Soup',
  notes: null,
  mealTime: null,
  status: 'Planned',
  actualProducts: [],
  calories: 300,
  plannedCalories: 300,
};

const member = (over: Partial<HouseholdMember>): HouseholdMember => ({
  personId: 'person-1',
  displayName: 'Me',
  avatarUrl: null,
  role: 'Owner',
  nickname: null,
  isManaged: false,
  pendingEmail: null,
  awaitsAcceptance: false,
  ...over,
});
const members = [
  member({}),
  member({ personId: 'kid-1', displayName: 'Kid', role: 'Child', isManaged: true }),
  member({ personId: 'adult-1', displayName: 'Other', role: 'Adult' }),
];

const texts = {
  en: {
    add: 'Add a snack',
    submit: 'Add snack',
    save: 'Save changes',
    edit: 'Edit',
    remove: 'Delete',
    product: 'Product',
    amount: 'Amount',
    slot: 'Meal Type',
    menu: 'Actions for Banana (2 pcs)',
    banana: 'Banana (2 pcs)',
    row: 'Breakfast · snack',
    word: 'Snack',
    added: 'Snack added',
    removed: 'Snack removed',
    eaten: '0 of 1 eaten',
  },
  pl: {
    add: 'Dodaj przekąskę',
    submit: 'Dodaj przekąskę',
    save: 'Zapisz zmiany',
    edit: 'Edytuj',
    remove: 'Usuń',
    product: 'Produkt',
    amount: 'Ilość',
    slot: 'Typ posiłku',
    menu: 'Akcje dla: Banana (2 szt.)',
    banana: 'Banana (2 szt.)',
    row: 'Breakfast · przekąska',
    word: 'Przekąska',
    added: 'Przekąska dodana',
    removed: 'Przekąska usunięta',
    eaten: 'zjedzono 0 z 1',
  },
} as const;

let meals: MealEntryDto[];
let sent: { method: string; path: string; body?: unknown }[];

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

beforeEach(async () => {
  await i18n.changeLanguage('en');
  meals = [];
  sent = [];
  const note = async (request: Request) => {
    const text = await request.text();
    sent.push({
      method: request.method,
      path: new URL(request.url).pathname,
      ...(text ? { body: JSON.parse(text) as unknown } : {}),
    });
  };
  server.use(
    http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json(meals)),
    http.get(`${BASE}/api/v1/meal-schedule`, () => HttpResponse.json({ slots })),
    http.get(`${BASE}/api/v1/products`, () =>
      HttpResponse.json({ items: [{ id: 'banana', name: 'Banana' }], totalCount: 1 }),
    ),
    http.post(`${BASE}/api/v1/meals/snacks`, async ({ request }) => {
      await note(request);
      meals = [...meals, snack];
      return HttpResponse.json(snack.id, { status: 201 });
    }),
    http.put(`${BASE}/api/v1/meals/snacks/:id`, async ({ request }) => {
      await note(request);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${BASE}/api/v1/meals/:id`, async ({ request }) => {
      await note(request);
      meals = meals.filter((m) => m.id !== snack.id);
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

function renderAt(url: string, myRole = 'Owner') {
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <Calendar /> },
      { path: '/today', element: <Dashboard /> },
    ],
    { initialEntries: [url] },
  );
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper myRole={myRole} members={members}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

const screens = { Today: '/today', 'the day view': `/calendar?view=day&date=${day(0)}` };

async function pickBanana(dialog: HTMLElement, text: (typeof texts)['en' | 'pl'], amount: string) {
  const product = within(dialog).getByRole('combobox', { name: text.product });
  await userEvent.type(product, 'ban');
  await userEvent.click(await within(dialog).findByRole('option', { name: 'Banana' }));
  await userEvent.type(within(dialog).getByRole('spinbutton', { name: text.amount }), amount);
}

describe.each(['en', 'pl'] as const)('a snack (%s)', (language) => {
  const text = texts[language];

  beforeEach(async () => {
    await i18n.changeLanguage(language);
  });

  it.each(Object.entries(screens))(
    'is added from %s and shows as eaten at once',
    async (_, url) => {
      renderAt(url);
      // The slot is suggested only once the meal times are loaded.
      await userEvent.click(await screen.findByRole('button', { name: text.add }));
      const dialog = await screen.findByRole('dialog', { name: text.add });
      await userEvent.selectOptions(
        within(dialog).getByRole('combobox', { name: text.slot }),
        await within(dialog).findByRole('option', { name: 'Breakfast' }),
      );
      await pickBanana(dialog, text, '0.04');
      await userEvent.click(within(dialog).getByRole('button', { name: text.submit }));

      expect(await screen.findByText(text.added)).toBeInTheDocument();
      expect(sent).toEqual([
        {
          method: 'POST',
          path: '/api/v1/meals/snacks',
          body: {
            date: day(0),
            mealSlotId: 'breakfast',
            products: [{ productId: 'banana', amount: 0.04, unit: 'g' }],
            notes: null,
            mealTime: null,
            personId: null,
            clientRequestId: expect.any(String) as unknown,
          },
        },
      ]);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText(text.banana)).toBeInTheDocument();
    },
  );

  it.each(Object.entries(screens))('is changed from %s', async (_, url) => {
    meals = [snack];
    renderAt(url);
    await userEvent.click(await screen.findByRole('button', { name: text.menu }));
    await userEvent.click(await screen.findByRole('menuitem', { name: text.edit }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: text.slot }),
      await within(dialog).findByRole('option', { name: 'Dinner' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: text.save }));

    await waitFor(() => {
      expect(sent).toEqual([
        {
          method: 'PUT',
          path: '/api/v1/meals/snacks/snack-1',
          body: {
            date: day(0),
            mealSlotId: 'dinner',
            products: [{ productId: 'banana', amount: 2, unit: 'piece' }],
            notes: 'after a run',
            mealTime: '10:30',
          },
        },
      ]);
    });
  });

  it.each(Object.entries(screens))('is deleted from %s, and the focus stays', async (_, url) => {
    meals = [snack];
    renderAt(url);
    await userEvent.click(await screen.findByRole('button', { name: text.menu }));
    await userEvent.click(await screen.findByRole('menuitem', { name: text.remove }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(text.banana);
    await userEvent.click(within(dialog).getByRole('button', { name: text.remove }));

    expect(await screen.findByText(text.removed)).toBeInTheDocument();
    expect(sent).toEqual([{ method: 'DELETE', path: '/api/v1/meals/snack-1' }]);
    await waitFor(() => {
      expect(screen.queryByText(text.banana)).not.toBeInTheDocument();
      expect(document.body).not.toHaveFocus();
    });
  });

  it('is told apart from a planned meal on Today, and not counted as one', async () => {
    meals = [snack, planned];
    renderAt('/today');

    expect(await screen.findByText(text.row)).toBeInTheDocument();
    expect(screen.getByText(text.eaten)).toBeInTheDocument();
  });

  it('shows only the word on Today when its slot is named so in either language', async () => {
    const names = ['Snack', 'Przekąska', ' PRZEKĄSKA '];
    meals = names.map((mealSlotName, i) => ({ ...snack, id: `snack-${String(i)}`, mealSlotName }));
    renderAt('/today');

    expect(await screen.findAllByText(text.word)).toHaveLength(names.length);
  });
});

describe('what a snack offers', () => {
  const views = { ...screens, 'the week view': `/calendar?view=week&date=${day(0)}` };

  it.each(Object.entries(views))('is only to change or delete it in %s', async (name, url) => {
    meals = [snack];
    renderAt(url);

    await userEvent.click(
      await screen.findByRole('button', {
        name: name === 'the week view' ? /^Banana \(2 pcs\)/ : 'Actions for Banana (2 pcs)',
      }),
    );

    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
      'Edit',
      'Delete',
    ]);
    expect(screen.queryByRole('button', { name: /not eaten/, hidden: true })).toBeNull();
  });

  it.each(Object.entries(screens))('is shown as done to a guest in %s', async (_, url) => {
    meals = [snack];
    renderAt(url, 'Guest');

    expect(await screen.findByText('Banana (2 pcs)')).toBeInTheDocument();
    expect(screen.getByLabelText('Done')).toBeInTheDocument();
    expect(screen.queryByLabelText('Modified')).not.toBeInTheDocument();
  });

  it.each(Object.entries(screens))('is nothing to a guest in %s', async (_, url) => {
    meals = [snack];
    renderAt(url, 'Guest');

    expect(await screen.findByText('Banana (2 pcs)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a snack' })).not.toBeInTheDocument();
  });

  it.each(['day', 'week'])(
    'is nothing in the %s view to an adult who may plan for that person but not log',
    async (view) => {
      meals = [{ ...snack, personId: 'adult-1' }];
      renderAt(`/calendar?view=${view}&date=${day(0)}&person=adult-1`);

      expect(await screen.findByText('Banana (2 pcs)')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Banana/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add a snack' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add meal' })).toBeInTheDocument();
    },
  );

  it('is recorded for the managed member whose plan is shown', async () => {
    renderAt(`${screens['the day view']}&person=kid-1`);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    const dialog = await screen.findByRole('dialog');
    await pickBanana(dialog, texts.en, '1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add snack' }));

    await waitFor(() => {
      expect(sent).toEqual([
        expect.objectContaining({
          body: expect.objectContaining({ personId: 'kid-1' }) as unknown,
        }),
      ]);
    });
  });
});

describe('saving a snack again', () => {
  it('uses the same request id after a lost answer, and a new one for the next snack', async () => {
    const ids: string[] = [];
    let lost = true;
    server.use(
      http.post(`${BASE}/api/v1/meals/snacks`, async ({ request }) => {
        ids.push(((await request.json()) as { clientRequestId: string }).clientRequestId);
        return lost ? HttpResponse.error() : HttpResponse.json(snack.id, { status: 201 });
      }),
    );
    renderAt('/today');
    const fillIn = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.selectOptions(
        within(dialog).getByRole('combobox', { name: 'Meal Type' }),
        await within(dialog).findByRole('option', { name: 'Breakfast' }),
      );
      await pickBanana(dialog, texts.en, '1');
    };
    const save = async (requests: number) => {
      await userEvent.click(await screen.findByRole('button', { name: 'Add snack' }));
      await waitFor(() => {
        expect(ids).toHaveLength(requests);
      });
    };

    await fillIn();
    await save(1);
    lost = false;
    await save(2);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await fillIn();
    await save(3);

    expect(ids[0]).toEqual(expect.any(String));
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});

describe('a snack whose answer was lost', () => {
  it.each(Object.entries(screens))('shows on %s once the form is closed', async (_, url) => {
    server.use(
      http.post(`${BASE}/api/v1/meals/snacks`, () => {
        meals = [snack];
        return HttpResponse.error();
      }),
    );
    renderAt(url);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Meal Type' }),
      await within(dialog).findByRole('option', { name: 'Breakfast' }),
    );
    await pickBanana(dialog, texts.en, '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add snack' }));
    await screen.findByRole('alert');

    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(await screen.findByText('Banana (2 pcs)')).toBeInTheDocument();
  });
});

describe('deleting a snack', () => {
  it.each(Object.entries(screens))(
    'leaves the question about another one open in %s',
    async (_, url) => {
      const apple = {
        ...snack,
        id: 'snack-2',
        actualProducts: snack.actualProducts.map((p) => ({ ...p, productName: 'Apple' })),
      };
      meals = [snack, apple];
      const answer = Promise.withResolvers<undefined>();
      server.use(
        http.delete(`${BASE}/api/v1/meals/:id`, async () => {
          await answer.promise;
          meals = [apple];
          return new HttpResponse(null, { status: 204 });
        }),
      );
      renderAt(url);
      const ask = async (name: string) => {
        await userEvent.click(
          await screen.findByRole('button', { name: `Actions for ${name} (2 pcs)` }),
        );
        await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
        return screen.findByRole('dialog');
      };

      await userEvent.click(within(await ask('Banana')).getByRole('button', { name: 'Delete' }));
      await userEvent.keyboard('{Escape}');
      await ask('Apple');
      answer.resolve(undefined);

      expect(await screen.findByText('Snack removed')).toBeInTheDocument();
      await delay(50);
      expect(screen.getByRole('dialog')).toHaveTextContent('Apple');
    },
  );
});

describe('the day of a snack', () => {
  // In the middle of a month, so that the calendar shows the days around it.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const openDays = async () => {
    renderAt('/today');
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    const dialog = await screen.findByRole('dialog');
    await pickBanana(dialog, texts.en, '1');
    await userEvent.click(within(dialog).getByRole('button', { name: /15 Dec 2026/ }));
    return dialog;
  };
  const dayButton = (name: string) => screen.findByRole('button', { name: new RegExp(name) });
  const saved = async (dialog: HTMLElement) => {
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add snack' }));
    await screen.findByText('Snack added');
    return sent[0]?.body;
  };

  it('is not later than today, and stays when it is pressed again', async () => {
    const dialog = await openDays();

    expect(await dayButton('16 December 2026')).toBeDisabled();
    await userEvent.click(await dayButton('15 December 2026'));
    expect(await saved(dialog)).toMatchObject({ date: '2026-12-15' });
  });

  it('can be an earlier one', async () => {
    const dialog = await openDays();

    await userEvent.click(await dayButton('14 December 2026'));
    expect(await saved(dialog)).toMatchObject({ date: '2026-12-14' });
  });
});

describe('the snack form', () => {
  it('is not offered on a day to come', async () => {
    renderAt(`/calendar?view=day&date=${day(1)}`);

    expect(await screen.findByRole('button', { name: 'Add meal' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a snack' })).not.toBeInTheDocument();
  });

  it('suggests the meal slot of the time of day for today only', async () => {
    renderAt(screens['the day view']);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    expect(await screen.findByRole('combobox', { name: 'Meal Type' })).toHaveValue('breakfast');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Meal Type' })).toHaveValue('');
    await pickBanana(dialog, texts.en, '1');
    expect(within(dialog).getByText('Choose a meal type.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add snack' })).toBeDisabled();
  });

  it('asks before it throws away what was typed', async () => {
    renderAt(screens['the day view']);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    await userEvent.type(await screen.findByRole('spinbutton', { name: 'Amount' }), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('stays open with Escape while it is being saved', async () => {
    const answer = Promise.withResolvers<undefined>();
    server.use(
      http.post(`${BASE}/api/v1/meals/snacks`, async () => {
        await answer.promise;
        return HttpResponse.json(snack.id, { status: 201 });
      }),
    );
    renderAt('/today');
    await userEvent.click(await screen.findByRole('button', { name: 'Add a snack' }));
    const dialog = await screen.findByRole('dialog');
    await pickBanana(dialog, texts.en, '1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add snack' }));
    await userEvent.keyboard('{Escape}');

    expect(screen.getByRole('dialog', { name: 'Add a snack' })).toBeInTheDocument();
    answer.resolve(undefined);
    expect(await screen.findByText('Snack added')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('names a product that is no longer available, and stays open', async () => {
    meals = [snack];
    server.use(
      http.put(`${BASE}/api/v1/meals/snacks/:id`, () =>
        HttpResponse.json(
          { status: 404, code: 'diet_planner.product_unavailable', resourceId: 'banana' },
          { status: 404 },
        ),
      ),
    );
    renderAt(screens['the day view']);
    await userEvent.click(await screen.findByRole('button', { name: texts.en.menu }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText(/“Banana” is no longer available/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('a slot that holds only a snack', () => {
  it('can still be planned in the week view', async () => {
    meals = [snack];
    renderAt(`/calendar?view=week&date=${day(0)}`);
    await screen.findByRole('button', { name: /^Banana/ });
    const cell = screen.getByRole('button', { name: /^Banana/ }).closest('[role="gridcell"]');

    expect(
      within(cell as HTMLElement).getByRole('button', { name: 'Add Meal' }),
    ).toBeInTheDocument();
  });

  it('leaves the snack out of the meals of the day', async () => {
    meals = [snack, planned];
    renderAt(screens['the day view']);

    expect(await screen.findByText('0 / 1')).toBeInTheDocument();
    expect(screen.getByTestId('day-summary-calories')).toHaveTextContent('180');
  });
});
