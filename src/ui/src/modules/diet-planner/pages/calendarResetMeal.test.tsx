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

/** Serves one meal of today and records the id of every reset request. */
function serveMeal(status: 'Done' | 'Modified', { status: resetStatus = 204 } = {}) {
  const resets: string[] = [];
  server.use(
    http.get(`${BASE}/api/v1/meals`, () =>
      HttpResponse.json([
        {
          id: 'meal-1',
          personId: 'person-1',
          personName: 'Me',
          date: todayStr(),
          mealSlotId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
          mealSlotName: 'Breakfast',
          mealSlotSortOrder: 0,
          recipeId: 'recipe-1',
          recipeName: 'Oatmeal',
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
        },
      ]),
    ),
    http.patch(`${BASE}/api/v1/meals/:id/reset`, ({ params }) => {
      resets.push(String(params.id));
      return new HttpResponse(null, { status: resetStatus });
    }),
  );
  return resets;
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
    tick: 'Mark Oatmeal not eaten',
    menu: 'Actions for Oatmeal',
    reset: 'Revert to planned',
    cancel: 'Cancel',
    title: 'Revert to planned?',
    description:
      'Reverting "Oatmeal" to planned deletes the record of what was actually eaten. This cannot be undone.',
    done: 'Reverted to planned',
    failed: 'Failed to revert',
  },
  pl: {
    tick: 'Oznacz „Oatmeal” jako niezjedzony',
    menu: 'Akcje dla: Oatmeal',
    reset: 'Cofnij do zaplanowanego',
    cancel: 'Anuluj',
    title: 'Cofnąć do zaplanowanego?',
    description:
      'Cofnięcie posiłku „Oatmeal” do zaplanowanego usunie zapis tego, co naprawdę zjedzono. Tej operacji nie można cofnąć.',
    done: 'Cofnięto do zaplanowanego',
    failed: 'Nie udało się cofnąć',
  },
} as const;

describe.each(['en', 'pl'] as const)('Calendar — reverting a meal (%s)', (language) => {
  const text = texts[language];

  beforeEach(async () => {
    await i18n.changeLanguage(language);
  });

  async function pressTick() {
    await userEvent.click(await screen.findByRole('button', { name: text.tick }));
  }

  async function pickMenuReset() {
    await userEvent.click(await screen.findByRole('button', { name: text.menu }));
    await userEvent.click(screen.getByRole('menuitem', { name: text.reset }));
  }

  async function pickWeekReset() {
    await userEvent.click(await screen.findByRole('button', { name: /Oatmeal/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: text.reset }));
  }

  it.each([
    ['the tick', 'day', pressTick],
    ["the day menu's reset", 'day', pickMenuReset],
    ["the week menu's reset", 'week', pickWeekReset],
  ] as const)('asks before %s throws away a modified record', async (_, view, ask) => {
    const resets = serveMeal('Modified');
    renderCalendar(view);

    await ask();

    const dialog = await screen.findByRole('dialog', { name: text.title });
    expect(dialog).toHaveAccessibleDescription(text.description);
    expect(resets).toEqual([]);

    await userEvent.click(within(dialog).getByRole('button', { name: text.reset }));

    expect(await screen.findByText(text.done)).toBeInTheDocument();
    expect(resets).toEqual(['meal-1']);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('keeps the record when cancelled', async () => {
    const resets = serveMeal('Modified');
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
    serveMeal('Modified', { status: 500 });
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
    const resets = serveMeal('Done');
    renderCalendar('day');

    await act();

    expect(await screen.findByText(text.done)).toBeInTheDocument();
    expect(resets).toEqual(['meal-1']);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
