/**
 * Calendar: reverting a Modified meal deletes what was recorded as eaten, so it asks first (#1080).
 */
import { dietPlannerModule } from '@modules/diet-planner';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';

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

function meal(id: string, recipeName: string, status: 'Done' | 'Modified') {
  return {
    id,
    personId: 'person-1',
    personName: 'Me',
    date: todayStr(),
    mealSlotId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
    mealSlotName: 'Breakfast',
    mealSlotSortOrder: 0,
    recipeId: 'recipe-1',
    recipeName,
    servings: 1,
    notes: null,
    mealTime: null,
    sequenceOrder: null,
    status,
    calories: 300,
    protein: 10,
    carbs: 50,
    fat: 5,
    fiber: 4,
    actualRecipe: null,
    actualProducts: [],
  };
}

/** Planned as porridge, eaten as soup. */
const modifiedMeal = {
  ...meal('meal-1', 'Oatmeal', 'Modified'),
  actualRecipe: { id: 'recipe-2', name: 'Soup', image: null, hidden: false, available: true },
};
const doneMeal = meal('meal-2', 'Toast', 'Done');

/** Serves meals of today and records the id of every reset request. A held id waits for `release`. */
function serveMeals(
  meals: object[],
  { resetStatus = 204, hold }: { resetStatus?: number; hold?: string } = {},
) {
  const resets: string[] = [];
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json(meals)),
    http.patch(`${BASE}/api/v1/meals/:id/reset`, async ({ params }) => {
      resets.push(String(params.id));
      if (params.id === hold) await released;
      return new HttpResponse(null, { status: resetStatus });
    }),
  );
  return { resets, release };
}

function renderCalendar(view: 'day' | 'week') {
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

const texts = {
  en: {
    tick: (name: string) => `Mark ${name} not eaten`,
    menu: (name: string) => `Actions for ${name}`,
    reset: 'Revert to planned',
    cancel: 'Cancel',
    title: 'Revert to planned?',
    description: (name: string) =>
      `Reverting "${name}" to planned deletes the record of what was actually eaten. This cannot be undone.`,
    done: 'Reverted to planned',
    failed: 'Failed to revert',
  },
  pl: {
    tick: (name: string) => `Oznacz „${name}” jako niezjedzony`,
    menu: (name: string) => `Akcje dla: ${name}`,
    reset: 'Cofnij do zaplanowanego',
    cancel: 'Anuluj',
    title: 'Cofnąć do zaplanowanego?',
    description: (name: string) =>
      `Cofnięcie posiłku „${name}” do zaplanowanego usunie zapis tego, co naprawdę zjedzono. Tej operacji nie można cofnąć.`,
    done: 'Cofnięto do zaplanowanego',
    failed: 'Nie udało się cofnąć',
  },
} as const;

describe.each(['en', 'pl'] as const)('Calendar — reverting a meal (%s)', (language) => {
  const text = texts[language];

  beforeEach(async () => {
    await i18n.changeLanguage(language);
  });

  async function pressTick(name = 'Soup') {
    await userEvent.click(await screen.findByRole('button', { name: text.tick(name) }));
  }

  async function pickMenuReset(name = 'Soup') {
    await userEvent.click(await screen.findByRole('button', { name: text.menu(name) }));
    await userEvent.click(screen.getByRole('menuitem', { name: text.reset }));
  }

  async function pickWeekReset() {
    await userEvent.click(await screen.findByRole('button', { name: /Soup/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: text.reset }));
  }

  it.each([
    ['the tick', 'day', pressTick],
    ["the day menu's reset", 'day', pickMenuReset],
    ["the week menu's reset", 'week', pickWeekReset],
  ] as const)('asks before %s throws away a modified record', async (_, view, ask) => {
    const { resets } = serveMeals([modifiedMeal]);
    renderCalendar(view);

    await ask();

    const dialog = await screen.findByRole('dialog', { name: text.title });
    expect(dialog).toHaveAccessibleDescription(text.description('Soup'));
    expect(resets).toEqual([]);

    await userEvent.click(within(dialog).getByRole('button', { name: text.reset }));

    expect(await screen.findByText(text.done)).toBeInTheDocument();
    expect(resets).toEqual(['meal-1']);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('names the planned recipe when only products were recorded', async () => {
    serveMeals([
      {
        ...meal('meal-1', 'Oatmeal', 'Modified'),
        actualProducts: [
          { id: 'line-1', productId: 'product-1', productName: 'Apple', amount: 1, unit: 'piece' },
        ],
      },
    ]);
    renderCalendar('day');

    await pressTick('Oatmeal');

    const dialog = await screen.findByRole('dialog', { name: text.title });
    expect(dialog).toHaveAccessibleDescription(text.description('Oatmeal'));
  });

  it('keeps the question of one meal open when the revert of another finishes', async () => {
    const { resets, release } = serveMeals([modifiedMeal, doneMeal], { hold: doneMeal.id });
    renderCalendar('day');

    await pressTick('Toast');
    await pressTick();
    const dialog = await screen.findByRole('dialog', { name: text.title });
    release();

    expect(await screen.findByText(text.done)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(resets).toEqual([doneMeal.id]);
  });

  it('blocks both buttons while the revert is on its way', async () => {
    const { resets, release } = serveMeals([modifiedMeal], { hold: modifiedMeal.id });
    renderCalendar('day');

    await pressTick();
    const dialog = await screen.findByRole('dialog', { name: text.title });
    const confirm = within(dialog).getByRole('button', { name: text.reset });
    await userEvent.click(confirm);

    await waitFor(() => {
      expect(confirm).toBeDisabled();
    });
    expect(within(dialog).getByRole('button', { name: text.cancel })).toBeDisabled();
    await userEvent.click(confirm);
    release();

    expect(await screen.findByText(text.done)).toBeInTheDocument();
    expect(resets).toEqual([modifiedMeal.id]);
  });

  it('keeps the record when cancelled', async () => {
    const { resets } = serveMeals([modifiedMeal]);
    renderCalendar('day');

    await pressTick();
    const dialog = await screen.findByRole('dialog', { name: text.title });
    await userEvent.click(within(dialog).getByRole('button', { name: text.cancel }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(resets).toEqual([]);
  });

  it('stays open when the request fails', async () => {
    serveMeals([modifiedMeal], { resetStatus: 500 });
    renderCalendar('day');

    await pressTick();
    const dialog = await screen.findByRole('dialog', { name: text.title });
    await userEvent.click(within(dialog).getByRole('button', { name: text.reset }));

    expect(await screen.findByText(text.failed)).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it.each([
    ['the tick', pressTick],
    ["the menu's reset", pickMenuReset],
  ] as const)('reverts a done meal through %s without a question', async (_, act) => {
    const { resets } = serveMeals([doneMeal]);
    renderCalendar('day');

    await act('Toast');

    expect(await screen.findByText(text.done)).toBeInTheDocument();
    expect(resets).toEqual([doneMeal.id]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
