/**
 * What the Calendar page sends when a meal is added or edited, through the real MealForm.
 */
import { ToastProvider } from '@shared/context/ToastContext';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';
const SLOT_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const LUNCH_ID = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

function isoDay(date: Date) {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

beforeEach(() => {
  server.use(
    http.get(`${BASE}/api/v1/meal-schedule`, () =>
      HttpResponse.json({
        id: 's',
        slots: [{ id: SLOT_ID, name: 'Breakfast', defaultTime: '07:00:00', sortOrder: 0 }],
      }),
    ),
    http.get(`${BASE}/api/v1/recipes`, () =>
      HttpResponse.json({ items: [{ id: 'recipe-1', name: 'Oatmeal' }] }),
    ),
  );
});

function renderCalendar(url: string) {
  const router = createMemoryRouter([{ path: '/calendar', element: <Calendar /> }], {
    initialEntries: [url],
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

/** Adds a meal through the header button and returns the date that was sent. */
async function addedMealDate(url: string) {
  let sent: unknown;
  server.use(
    http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
      sent = ((await request.json()) as { date: string }).date;
      return HttpResponse.json('meal-1', { status: 201 });
    }),
  );
  renderCalendar(url);

  await userEvent.click(await screen.findByRole('button', { name: 'calendar.add_meal' }));
  await userEvent.type(screen.getByLabelText('meal_form.recipe_label'), 'Oat');
  await userEvent.click(await screen.findByRole('option', { name: 'Oatmeal' }));
  await userEvent.click(screen.getByRole('button', { name: 'meal_form.add_btn' }));

  await waitFor(() => {
    expect(sent).toBeDefined();
  });
  return sent;
}

/** Opens the given stored meal for editing, applies `change`, saves, and returns the PUT body. */
async function editedMeal(change: () => Promise<void> = () => Promise.resolve()) {
  let sent: unknown;
  server.use(
    http.get(`${BASE}/api/v1/meal-schedule`, () =>
      HttpResponse.json({
        id: 's',
        slots: [
          { id: SLOT_ID, name: 'Breakfast', defaultTime: '07:00:00', sortOrder: 0 },
          { id: LUNCH_ID, name: 'Lunch', defaultTime: '13:00:00', sortOrder: 1 },
        ],
      }),
    ),
    http.get(`${BASE}/api/v1/meals`, () =>
      HttpResponse.json([
        {
          id: 'meal-1',
          date: '2020-01-15',
          mealSlotId: SLOT_ID,
          mealSlotName: 'Breakfast',
          mealSlotDefaultTime: '07:00:00',
          mealSlotSortOrder: 0,
          recipeId: 'recipe-1',
          recipeName: 'Oatmeal',
          actualProducts: [],
          servings: 1,
          notes: null,
          mealTime: '08:15:00',
          sequenceOrder: 2,
          status: 'Planned',
        },
      ]),
    ),
    http.put(`${BASE}/api/v1/meals/:id`, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderCalendar('/calendar?view=day&date=2020-01-15');

  await userEvent.click(
    await screen.findByRole('button', { name: 'calendar.meal_actions.menu_for' }),
  );
  await userEvent.click(await screen.findByRole('menuitem', { name: 'common.edit' }));
  await screen.findByRole('option', { name: 'Lunch' });
  await change();
  await userEvent.click(screen.getByRole('button', { name: 'meal_form.save_btn' }));

  await waitFor(() => {
    expect(sent).toBeDefined();
  });
  return sent;
}

describe('Calendar — meal time and order', () => {
  it('keeps both when a meal is saved unchanged', async () => {
    const sent = await editedMeal();
    expect(sent).toMatchObject({ mealTime: '08:15', sequenceOrder: 2 });
    expect(sent).not.toHaveProperty('clientRequestId');
  });

  it('drops the order but keeps the time when the meal moves to another slot', async () => {
    const sent = await editedMeal(() =>
      userEvent.selectOptions(screen.getByLabelText('meal_form.meal_type_label'), LUNCH_ID),
    );
    expect(sent).toMatchObject({ mealTime: '08:15', sequenceOrder: null });
  });

  it('sends no time once it is cleared', async () => {
    const sent = await editedMeal(() =>
      userEvent.click(screen.getByRole('button', { name: 'meal_form.clear_time' })),
    );
    expect(sent).toMatchObject({ mealTime: null, sequenceOrder: 2 });
  });

  it('sends the time typed for a new meal', async () => {
    let sent: unknown;
    server.use(
      http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json('meal-1', { status: 201 });
      }),
    );
    renderCalendar('/calendar?view=day&date=2020-01-15');

    await userEvent.click(await screen.findByRole('button', { name: 'calendar.add_meal' }));
    await userEvent.type(screen.getByLabelText('meal_form.recipe_label'), 'Oat');
    await userEvent.click(await screen.findByRole('option', { name: 'Oatmeal' }));
    await userEvent.type(screen.getByLabelText('meal_form.time_label'), '10:45');
    await userEvent.click(screen.getByRole('button', { name: 'meal_form.add_btn' }));

    await waitFor(() => {
      expect(sent).toMatchObject({ mealTime: '10:45', sequenceOrder: null });
    });
  });
});

describe('Calendar — date of a meal added from the header', () => {
  it('uses the viewed day in day view', async () => {
    expect(await addedMealDate('/calendar?view=day&date=2020-01-15')).toBe('2020-01-15');
  });

  it('uses today in week view when the shown week includes it', async () => {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const otherDay = new Date(monday);
    if (isoDay(otherDay) === isoDay(new Date())) otherDay.setDate(otherDay.getDate() + 1);

    expect(await addedMealDate(`/calendar?view=week&date=${isoDay(otherDay)}`)).toBe(
      isoDay(new Date()),
    );
  });

  it('uses the first shown day in week view of another week', async () => {
    // Wednesday; weeks start on Monday by default.
    expect(await addedMealDate('/calendar?view=week&date=2020-01-15')).toBe('2020-01-13');
  });
});

describe('Calendar — saving a meal once', () => {
  /** Adds a meal while the server is slow; returns the number of requests and the way to answer. */
  async function slowAdd() {
    const answer = Promise.withResolvers<undefined>();
    const received = vi.fn();
    server.use(
      http.post(`${BASE}/api/v1/meals`, async () => {
        received();
        await answer.promise;
        return HttpResponse.json('meal-1', { status: 201 });
      }),
    );
    renderCalendar('/calendar?view=day&date=2020-01-15');
    await userEvent.click(await screen.findByRole('button', { name: 'calendar.add_meal' }));
    await userEvent.type(screen.getByLabelText('meal_form.recipe_label'), 'Oat');
    await userEvent.click(await screen.findByRole('option', { name: 'Oatmeal' }));
    return { received, answer };
  }

  it('sends one request for two clicks before the button is disabled', async () => {
    const { received, answer } = await slowAdd();
    const add = screen.getByRole('button', { name: 'meal_form.add_btn' });

    act(() => {
      add.click();
      add.click();
    });
    answer.resolve(undefined);

    expect(await screen.findByText('meal_form.add_success')).toBeInTheDocument();
    expect(received).toHaveBeenCalledOnce();
  });

  it('sends the same request id again after a lost answer, and a new one for the next meal', async () => {
    const ids: string[] = [];
    let lost = true;
    server.use(
      http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
        ids.push(((await request.json()) as { clientRequestId: string }).clientRequestId);
        return lost ? HttpResponse.error() : HttpResponse.json('meal-1', { status: 201 });
      }),
    );
    renderCalendar('/calendar?view=day&date=2020-01-15');
    const fillIn = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'calendar.add_meal' }));
      await userEvent.type(screen.getByLabelText('meal_form.recipe_label'), 'Oat');
      await userEvent.click(await screen.findByRole('option', { name: 'Oatmeal' }));
    };
    const save = async (requests: number) => {
      await userEvent.click(await screen.findByRole('button', { name: 'meal_form.add_btn' }));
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

  it('shows a meal that was saved although its answer was lost, once the form is closed', async () => {
    let meals: object[] = [];
    server.use(
      http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json(meals)),
      http.post(`${BASE}/api/v1/meals`, () => {
        meals = [
          {
            id: 'meal-1',
            personId: 'me',
            date: '2020-01-15',
            mealSlotId: SLOT_ID,
            mealSlotName: 'Breakfast',
            mealSlotDefaultTime: '07:00:00',
            mealSlotSortOrder: 0,
            recipeId: 'recipe-1',
            recipeName: 'Oatmeal',
            actualRecipe: null,
            actualProducts: [],
            servings: 1,
            status: 'Planned',
          },
        ];
        return HttpResponse.error();
      }),
    );
    renderCalendar('/calendar?view=day&date=2020-01-15');
    await userEvent.click(await screen.findByRole('button', { name: 'calendar.add_meal' }));
    await userEvent.type(screen.getByLabelText('meal_form.recipe_label'), 'Oat');
    await userEvent.click(await screen.findByRole('option', { name: 'Oatmeal' }));
    await userEvent.click(screen.getByRole('button', { name: 'meal_form.add_btn' }));
    await screen.findByRole('alert');

    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'common.unsaved.discard' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(await screen.findByText('Oatmeal')).toBeInTheDocument();
  });

  it('opens a usable form while an older save is still going, and leaves it open', async () => {
    const { answer } = await slowAdd();
    await userEvent.click(screen.getByRole('button', { name: 'meal_form.add_btn' }));
    expect(await screen.findByRole('button', { name: 'common.saving' })).toBeDisabled();

    await userEvent.keyboard('{Escape}');
    await userEvent.click(await screen.findByRole('button', { name: 'calendar.add_meal' }));
    expect(screen.getByRole('button', { name: 'meal_form.add_btn' })).toBeInTheDocument();

    answer.resolve(undefined);
    expect(await screen.findByText('meal_form.add_success')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'meal_form.add_btn' })).toBeInTheDocument();
  });
});
