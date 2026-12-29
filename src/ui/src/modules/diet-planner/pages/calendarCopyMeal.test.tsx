/**
 * What the Calendar page sends when a meal is copied, repeated for a week or moved.
 */
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { delay, http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';
import { dietPlannerModule } from '../index';

import Calendar from './Calendar';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';
const BREAKFAST = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const LUNCH = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

const signedIn = vi.hoisted(() => ({ subject: 'user-a' }));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: false, user: { profile: { sub: signedIn.subject } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const oatmeal = {
  id: 'meal-1',
  personId: 'me',
  personName: null,
  // A Wednesday; its week starts on Monday the 13th.
  date: '2020-01-15',
  mealSlotId: BREAKFAST,
  mealSlotName: 'Breakfast',
  mealSlotDefaultTime: '07:00:00',
  mealSlotSortOrder: 0,
  recipeId: 'recipe-1',
  recipeName: 'Oatmeal',
  recipeHidden: false,
  recipeDeleted: false,
  recipeAvailable: true,
  recipeImage: null,
  actualRecipe: null,
  actualProducts: [],
  servings: 1.5,
  notes: 'with nuts',
  mealTime: '08:15:00',
  sequenceOrder: 2,
  status: 'Done',
  calories: 400,
  plannedCalories: 400,
  protein: 1,
  carbs: 1,
  fat: 1,
  fiber: 1,
};

type ServedMeal = Omit<typeof oatmeal, 'recipeId' | 'recipeName' | 'actualProducts'> & {
  recipeId: string | null;
  recipeName: string | null;
  actualProducts: object[];
};

const snack: ServedMeal = {
  ...oatmeal,
  id: 'snack-1',
  recipeId: null,
  recipeName: null,
  status: 'Modified',
  actualProducts: [
    { id: 'l1', productId: 'p1', productName: 'Banana', amount: 100, unit: 'g', hidden: false },
  ],
};

interface Body {
  date: string;
  clientRequestId: string;
}
let created: Body[];
let refused: Set<string>;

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

beforeEach(() => {
  window.localStorage.clear();
  signedIn.subject = 'user-a';
});

function serveMeals(meals: ServedMeal[]) {
  created = [];
  refused = new Set();
  server.use(
    http.get(`${BASE}/api/v1/meal-schedule`, () =>
      HttpResponse.json({
        id: 's',
        slots: [
          { id: BREAKFAST, name: 'Breakfast', defaultTime: '07:00:00', sortOrder: 0 },
          { id: LUNCH, name: 'Lunch', defaultTime: '13:00:00', sortOrder: 1 },
        ],
      }),
    ),
    http.get(`${BASE}/api/v1/meals`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      const from = query.get('From') ?? '';
      const to = query.get('To') ?? '9999';
      const all = [
        ...meals,
        ...created.map((body, i) => ({ ...oatmeal, ...body, id: `c${String(i)}` })),
      ];
      return HttpResponse.json(all.filter((meal) => meal.date >= from && meal.date <= to));
    }),
    http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
      const body = (await request.json()) as Body;
      if (refused.has(body.date)) return HttpResponse.json({}, { status: 500 });
      created.push(body);
      return HttpResponse.json('new', { status: 201 });
    }),
  );
}

/** Saves like the server, once per request id, but no answer arrives until `restore` is called. */
function loseAnswers() {
  let lost = true;
  const requests: Body[] = [];
  server.use(
    http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
      const body = (await request.json()) as Body;
      requests.push(body);
      if (created.every((saved) => saved.clientRequestId !== body.clientRequestId))
        created.push(body);
      return lost ? HttpResponse.error() : HttpResponse.json('new', { status: 201 });
    }),
  );
  return {
    requests,
    restore: () => {
      lost = false;
    },
  };
}

function renderCalendar(url: string) {
  const router = createMemoryRouter(
    [
      { path: '/calendar', element: <Calendar /> },
      { path: '/recipes', element: <p>Recipes page</p> },
    ],
    { initialEntries: [url] },
  );
  const Wrapper = createWrapper();
  const { unmount } = render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
  return { router, unmount };
}

async function openAction(name: string) {
  await userEvent.click(await screen.findByRole('button', { name: /Oatmeal/ }));
  await userEvent.click(await screen.findByRole('menuitem', { name }));
  return within(await screen.findByRole('dialog'));
}

const dates = () => created.map((body) => body.date);

describe('copying a meal', () => {
  it('plans it for the next 7 days in one action', async () => {
    serveMeals([oatmeal]);
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');

    await userEvent.click(dialog.getByRole('button', { name: 'Next 7 days' }));
    expect(dialog.getByText('7 days selected')).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    // Seven saves in a row can take longer than the default second on a busy machine.
    expect(
      await screen.findByText('Meal copied to 7 days', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(dates()).toEqual([16, 17, 18, 19, 20, 21, 22].map((day) => `2020-01-${String(day)}`));
    // Nothing of what was eaten goes along: the server plans every new meal as not eaten.
    expect(created[0]).toEqual({
      date: '2020-01-16',
      mealSlotId: BREAKFAST,
      recipeId: 'recipe-1',
      servings: 1.5,
      notes: 'with nuts',
      mealTime: '08:15:00',
      sequenceOrder: null,
      personId: null,
      clientRequestId: expect.any(String) as unknown,
    });
  });

  it('copies to single days picked in the calendar', async () => {
    serveMeals([oatmeal]);
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');
    expect(dialog.getByRole('button', { name: 'Copy' })).toBeDisabled();
    expect(dialog.getByRole('button', { name: /15 January/ })).toBeDisabled();

    await userEvent.click(dialog.getByRole('button', { name: /24 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: /17 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    await waitFor(() => {
      expect(dates()).toEqual(['2020-01-17', '2020-01-24']);
    });
  });

  it('keeps only the failed days selected, so that a second try plans none twice', async () => {
    serveMeals([oatmeal]);
    refused.add('2020-01-18');
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');
    await userEvent.click(dialog.getByRole('button', { name: 'Next 7 days' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByText(/Copied to 6 of 7 days/)).toBeInTheDocument();
    expect(dialog.getByText('1 day selected')).toBeInTheDocument();
    refused.clear();
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByText('Meal copied to 1 day')).toBeInTheDocument();
    expect(dates()).toHaveLength(7);
    expect(dates().at(-1)).toBe('2020-01-18');
  });

  it('stays open while it copies, so that no day is planned twice', async () => {
    serveMeals([oatmeal]);
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
        await held;
        created.push((await request.json()) as Body);
        return HttpResponse.json('new', { status: 201 });
      }),
    );
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');
    await userEvent.click(dialog.getByRole('button', { name: 'Next 7 days' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    answer();

    // Seven saves in a row can take longer than the default second on a busy machine.
    expect(
      await screen.findByText('Meal copied to 7 days', {}, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(dates()).toHaveLength(7);
  });

  it('plans each day once when it is tried again after lost answers', async () => {
    serveMeals([oatmeal]);
    const { requests, restore } = loseAnswers();
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');
    await userEvent.click(dialog.getByRole('button', { name: /17 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: /18 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));
    await waitFor(() => {
      expect(requests).toHaveLength(2);
      expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled();
    });
    restore();
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByText('Meal copied to 2 days')).toBeInTheDocument();
    expect(requests).toHaveLength(4);
    expect(dates()).toEqual(['2020-01-17', '2020-01-18']);
  });

  it('plans a day again that was copied and is picked once more', async () => {
    serveMeals([oatmeal]);
    refused.add('2020-01-18');
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');
    await userEvent.click(dialog.getByRole('button', { name: /17 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: /18 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText(/Copied to 1 of 2 days/)).toBeInTheDocument();
    refused.clear();
    await userEvent.click(dialog.getByRole('button', { name: /17 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    expect(await screen.findByText('Meal copied to 2 days')).toBeInTheDocument();
    expect(dates()).toEqual(['2020-01-17', '2020-01-17', '2020-01-18']);
    expect(new Set(created.map((body) => body.clientRequestId)).size).toBe(3);
  });

  it('shows a copy that was saved although its answer was lost', async () => {
    serveMeals([oatmeal]);
    server.use(
      http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
        created.push((await request.json()) as Body);
        return HttpResponse.error();
      }),
    );
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Copy to days…');
    await userEvent.click(dialog.getByRole('button', { name: /17 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Oatmeal/, hidden: true })).toHaveLength(2);
    });
    expect(dialog.getByText('1 day selected')).toBeInTheDocument();
  });

  it.each([
    ['week', /Oatmeal/],
    ['day', 'Actions for Oatmeal'],
  ])('does not offer it for a recipe that cannot be planned again (%s)', async (view, name) => {
    serveMeals([{ ...oatmeal, recipeAvailable: false }]);
    renderCalendar(`/calendar?view=${view}&date=2020-01-15`);
    await userEvent.click(await screen.findByRole('button', { name }));

    expect(await screen.findByRole('menuitem', { name: 'Move to…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Copy to days…' })).not.toBeInTheDocument();
  });

  it("does not offer it for another person's private recipe", async () => {
    serveMeals([{ ...oatmeal, recipeHidden: true, recipeAvailable: false }]);
    renderCalendar('/calendar?view=week&date=2020-01-15');
    await userEvent.click(await screen.findByRole('button', { name: /Private recipe/ }));

    expect(await screen.findByRole('menuitem', { name: 'Move to…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Copy to days…' })).not.toBeInTheDocument();
  });
});

describe('a snack without a recipe', () => {
  it.each(['week', 'day'])('is neither copied nor moved (%s)', async (view) => {
    serveMeals([snack]);
    renderCalendar(`/calendar?view=${view}&date=2020-01-15`);
    await userEvent.click(await screen.findByRole('button', { name: /^(?!Mark).*Banana/ }));

    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Move to…' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Copy to days…' })).not.toBeInTheDocument();
  });

  it('is left out of the copied week, and does not keep that week from being filled', async () => {
    serveMeals([oatmeal, snack, { ...snack, id: 'snack-2', date: '2020-01-22' }]);
    renderCalendar('/calendar?view=week&date=2020-01-22');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Copy the week before (1 meal)' }),
    );

    expect(await screen.findByText('1 meal copied')).toBeInTheDocument();
    expect(created).toMatchObject([{ date: '2020-01-22', recipeId: 'recipe-1' }]);
    expect(screen.queryByText(/left out/)).not.toBeInTheDocument();
  });
});

describe('copying the week before', () => {
  it('fills an empty week, and leaves out recipes that cannot be planned again', async () => {
    serveMeals([
      oatmeal,
      { ...oatmeal, id: 'meal-2', date: '2020-01-19', mealSlotId: LUNCH },
      { ...oatmeal, id: 'meal-3', recipeHidden: true, recipeAvailable: false },
      { ...oatmeal, id: 'meal-4', recipeDeleted: true, recipeAvailable: false },
      // Of a former member of the household.
      { ...oatmeal, id: 'meal-5', recipeAvailable: false },
    ]);
    renderCalendar('/calendar?view=week&date=2020-01-22');

    expect(
      await screen.findByText('1 meal with a private recipe is left out.'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 meal with a deleted recipe is left out.')).toBeInTheDocument();
    expect(
      screen.getByText('1 meal with a recipe you can no longer open is left out.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copy the week before (2 meals)' }));

    expect(await screen.findByText('2 meals copied')).toBeInTheDocument();
    expect(created).toMatchObject([
      { date: '2020-01-22', mealSlotId: BREAKFAST, sequenceOrder: 2 },
      { date: '2020-01-26', mealSlotId: LUNCH },
    ]);
    expect(screen.queryByRole('button', { name: /week before/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Week of/ })).toHaveFocus();
  });

  it('is copied once, also when the view changes while it copies', async () => {
    serveMeals([oatmeal]);
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
        const body = (await request.json()) as Body;
        await held;
        created.push(body);
        return HttpResponse.json('new', { status: 201 });
      }),
    );
    renderCalendar('/calendar?view=week&date=2020-01-22');
    const name = 'Copy the week before (1 meal)';
    await userEvent.click(await screen.findByRole('button', { name }));
    await userEvent.click(screen.getByRole('radio', { name: 'Day' }));
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Week' }));

    const again = await screen.findByRole('button', { name });
    expect(again).toHaveAttribute('aria-disabled', 'true');
    // Not `userEvent`, which respects `pointer-events: none`; a key press does not.
    again.click();
    answer();

    expect(await screen.findByText('1 meal copied')).toBeInTheDocument();
    expect(dates()).toEqual(['2020-01-22']);
  });

  it('plans each meal once when it is tried again after lost answers, also two equal ones', async () => {
    serveMeals([oatmeal, { ...oatmeal, id: 'meal-2' }]);
    const { requests, restore } = loseAnswers();
    // The plan is read again before the server is done saving, so the week still looks empty.
    let early = true;
    server.use(
      http.get(`${BASE}/api/v1/meals`, ({ request }) =>
        early && new URL(request.url).searchParams.get('From') === '2020-01-20'
          ? HttpResponse.json([])
          : undefined,
      ),
    );
    renderCalendar('/calendar?view=week&date=2020-01-22');
    const button = await screen.findByRole('button', { name: 'Copy the week before (2 meals)' });
    await userEvent.click(button);
    await waitFor(() => {
      expect(requests).toHaveLength(2);
      expect(button).toHaveAttribute('aria-disabled', 'false');
    });
    restore();
    early = false;
    await userEvent.click(button);

    expect(await screen.findByText('2 meals copied')).toBeInTheDocument();
    expect(requests).toHaveLength(4);
    expect(dates()).toEqual(['2020-01-22', '2020-01-22']);
  });

  describe('that misses some meals', () => {
    const lunch = {
      ...oatmeal,
      id: 'meal-2',
      date: '2020-01-17',
      mealSlotId: LUNCH,
      mealSlotName: 'Lunch',
      recipeId: 'recipe-2',
      recipeName: 'Tomato soup',
    };

    async function copyWeek(button = 'Copy the week before (2 meals)') {
      const page = renderCalendar('/calendar?view=week&date=2020-01-22');
      await userEvent.click(await screen.findByRole('button', { name: button }));
      return page;
    }

    /** Like a reload: nothing but the browser storage is left. */
    async function reopen({ unmount }: { unmount: () => void }) {
      unmount();
      const page = renderCalendar('/calendar?view=week&date=2020-01-22');
      expect(await screen.findByRole('button', { name: /Oatmeal/ })).toBeInTheDocument();
      return page;
    }

    it('names them again after another page and after a reload, until the list is closed', async () => {
      serveMeals([oatmeal, lunch]);
      refused.add('2020-01-24');
      const page = await copyWeek();
      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();

      await act(() => page.router.navigate('/recipes'));
      expect(screen.getByText('Recipes page')).toBeInTheDocument();
      await act(() => page.router.navigate(-1));
      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();

      const reloaded = await reopen(page);
      expect(screen.getByText('Fri 24 Jan · Lunch · Tomato soup')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Close' }));
      await reopen(reloaded);
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
    });

    it('names them when the copy ends after the page was left', async () => {
      serveMeals([oatmeal, lunch]);
      let finish: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      server.use(
        http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
          const body = (await request.json()) as Body;
          if (body.date === '2020-01-24') {
            await held;
            return HttpResponse.json({}, { status: 500 });
          }
          created.push(body);
          return HttpResponse.json('new', { status: 201 });
        }),
      );
      const { router } = await copyWeek();
      await waitFor(() => {
        expect(created).toHaveLength(1);
      });
      await act(() => router.navigate('/recipes'));
      finish();
      expect(await screen.findByText('Copied 1 of 2 meals.')).toBeInTheDocument();
      await act(() => router.navigate(-1));

      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
    });

    /** Saves the first meal; the second one gets no answer until `finish` is called. */
    function stopAtSecondMeal() {
      let finish: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      server.use(
        http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
          const body = (await request.json()) as Body;
          if (body.date === '2020-01-24') await held;
          created.push(body);
          return HttpResponse.json('new', { status: 201 });
        }),
      );
      return () => {
        finish();
      };
    }

    it('names them after a reload in the middle of the copy', async () => {
      serveMeals([oatmeal, lunch]);
      const finish = stopAtSecondMeal();
      const page = await copyWeek();
      await waitFor(() => {
        expect(created).toHaveLength(1);
      });

      await reopen(page);

      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      expect(screen.getByText('Fri 24 Jan · Lunch · Tomato soup')).toBeInTheDocument();
      // Only now, so that the copy of the page before cannot write the list.
      finish();
    });

    /** No meal is saved until `finish` is called. */
    function stopAtFirstMeal() {
      let finish: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      server.use(
        http.post(`${BASE}/api/v1/meals`, async () => {
          await held;
          return HttpResponse.json({}, { status: 500 });
        }),
      );
      return () => {
        finish();
      };
    }

    /** The week as a reload finds it before anything was saved: empty, with the offer. */
    async function reopenEmpty({ unmount }: { unmount: () => void }) {
      unmount();
      const page = renderCalendar('/calendar?view=week&date=2020-01-22');
      expect(
        await screen.findByRole('button', { name: 'Copy the week before (2 meals)' }),
      ).toHaveAttribute('aria-disabled', 'false');
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
      return page;
    }

    it('names them when the first meal is saved only after the reload', async () => {
      serveMeals([oatmeal, lunch]);
      const finish = stopAtFirstMeal();
      const empty = await reopenEmpty(await copyWeek());
      created.push({ ...oatmeal, date: '2020-01-22', clientRequestId: 'late' });

      await reopen(empty);

      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      expect(screen.getByText('Fri 24 Jan · Lunch · Tomato soup')).toBeInTheDocument();
      finish();
    });

    it('forgets a copy that had saved nothing ten minutes after it started', async () => {
      onTestFinished(() => {
        vi.useRealTimers();
      });
      vi.useFakeTimers({ toFake: ['Date'] });
      serveMeals([oatmeal, lunch]);
      const finish = stopAtFirstMeal();
      const page = await copyWeek();
      const empty = await reopenEmpty(page);
      expect(window.localStorage).toHaveLength(1);

      vi.setSystemTime(Date.now() + 11 * 60 * 1000);
      await reopenEmpty(empty);

      await waitFor(() => {
        expect(window.localStorage).toHaveLength(0);
      });
      finish();
    });

    it('names none while the copy runs, also when the plan is read again meanwhile', async () => {
      serveMeals([oatmeal, lunch]);
      const finish = stopAtSecondMeal();
      const { router } = await copyWeek();
      await waitFor(() => {
        expect(created).toHaveLength(1);
      });

      // Leaving and opening the page reads the plan again, now with the first meal.
      await act(() => router.navigate('/recipes'));
      await act(() => router.navigate(-1));
      expect(await screen.findByRole('button', { name: /Oatmeal/ })).toBeInTheDocument();
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();

      finish();
      expect(await screen.findByText('2 meals copied')).toBeInTheDocument();
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
      expect(window.localStorage).toHaveLength(0);
    });

    it('keeps the list when the plan is read while the copy has saved nothing yet', async () => {
      serveMeals([oatmeal, lunch]);
      let save: () => void = () => undefined;
      const first = new Promise<void>((resolve) => {
        save = resolve;
      });
      let finish: () => void = () => undefined;
      const second = new Promise<void>((resolve) => {
        finish = resolve;
      });
      server.use(
        http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
          const body = (await request.json()) as Body;
          await (body.date === '2020-01-22' ? first : second);
          created.push(body);
          return HttpResponse.json('new', { status: 201 });
        }),
      );
      const page = await copyWeek();
      const week = watchWeek();
      await act(() => page.router.navigate('/recipes'));
      await act(() => page.router.navigate(-1));
      await waitFor(() => {
        expect(week.count).toBeGreaterThan(0);
      });
      expect(
        await screen.findByRole('button', { name: 'Copy the week before (2 meals)' }),
      ).toHaveAttribute('aria-disabled', 'true');
      save();
      await waitFor(() => {
        expect(created).toHaveLength(1);
      });

      await reopen(page);

      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      finish();
    });

    it('forgets them for good once all were added', async () => {
      serveMeals([oatmeal, { ...oatmeal, id: 'meal-2', date: '2020-01-17' }]);
      refused.add('2020-01-24');
      const page = await copyWeek();
      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      refused.clear();
      const dialog = await openAction('Copy to days…');
      await userEvent.click(dialog.getByRole('button', { name: /24 January/ }));
      await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));
      await waitFor(() => {
        expect(screen.queryByText('1 meal was not copied')).not.toBeInTheDocument();
      });

      created.pop();
      await reopen(page);
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
    });

    it('does not name them to another user of the browser', async () => {
      serveMeals([oatmeal, lunch]);
      refused.add('2020-01-24');
      const page = await copyWeek();
      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();

      signedIn.subject = 'user-b';
      const other = await reopen(page);
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();

      signedIn.subject = 'user-a';
      await reopen(other);
      expect(screen.getByText('1 meal was not copied')).toBeInTheDocument();
    });

    it('names them until the list is closed, also after another week and in the day view', async () => {
      serveMeals([oatmeal, lunch]);
      refused.add('2020-01-24');
      await copyWeek();

      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      expect(screen.getByText('Copied 1 of 2 meals.')).toBeInTheDocument();
      expect(screen.getByText('Fri 24 Jan · Lunch · Tomato soup')).toBeInTheDocument();
      expect(screen.queryByText(/^Wed 22 Jan · /)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.queryByText('1 meal was not copied')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('radio', { name: 'Day' }));
      expect(screen.getByText('1 meal was not copied')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByText('1 meal was not copied')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /22 January/ })).toHaveFocus();
    });

    it('names them in Polish', async () => {
      serveMeals([oatmeal, lunch]);
      refused.add('2020-01-24');
      await i18n.changeLanguage('pl');
      try {
        await copyWeek('Skopiuj poprzedni tydzień (2 posiłki)');

        expect(await screen.findByText('Nie skopiowano 1 posiłku')).toBeInTheDocument();
        expect(screen.getByText('pt., 24 sty · Lunch · Tomato soup')).toBeInTheDocument();
      } finally {
        await i18n.changeLanguage('en');
      }
    });

    it('does not name a meal that was saved although its answer was lost', async () => {
      serveMeals([oatmeal, lunch]);
      server.use(
        http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
          const body = (await request.json()) as Body;
          created.push(body);
          return body.date === '2020-01-24'
            ? HttpResponse.error()
            : HttpResponse.json('new', { status: 201 });
        }),
      );
      await copyWeek();

      expect(await screen.findByText('Copied 1 of 2 meals.')).toBeInTheDocument();
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
    });

    /** The connection drops during the first meal: it is saved, and no answer arrives. */
    function dropDuringFirstMeal({ saved }: { saved: boolean }) {
      let posts = 0;
      server.use(
        http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
          const body = (await request.json()) as Body;
          posts += 1;
          if (saved && posts === 1) created.push(body);
          return HttpResponse.error();
        }),
      );
    }

    /** Counts the answers for the copied week; `hold` keeps them back until `release`. */
    function watchWeek({ hold = false } = {}) {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const reads = { count: 0, release };
      server.use(
        http.get(`${BASE}/api/v1/meals`, async ({ request }) => {
          if (new URL(request.url).searchParams.get('From') === '2020-01-20') {
            reads.count += 1;
            if (hold && reads.count > 1) await held;
          }
          return undefined;
        }),
      );
      return reads;
    }

    it('names them when every answer was lost but a meal was saved', async () => {
      serveMeals([oatmeal, lunch]);
      dropDuringFirstMeal({ saved: true });
      const week = watchWeek({ hold: true });
      await copyWeek();

      expect(await screen.findByText('Failed to copy the week')).toBeInTheDocument();
      // The plan that was read before the copy is still empty: nothing is known yet.
      await waitFor(() => {
        expect(week.count).toBe(2);
      });
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
      week.release();

      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();
      expect(screen.getByText('Fri 24 Jan · Lunch · Tomato soup')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /week before/ })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /Week of/ })).toHaveFocus();
    });

    it('keeps the offer and the focus when nothing was saved', async () => {
      serveMeals([oatmeal, lunch]);
      dropDuringFirstMeal({ saved: false });
      const week = watchWeek();
      await copyWeek();
      const button = screen.getByRole('button', { name: 'Copy the week before (2 meals)' });

      expect(await screen.findByText('Failed to copy the week')).toBeInTheDocument();
      await waitFor(() => {
        expect(week.count).toBe(2);
        expect(button).toHaveAttribute('aria-disabled', 'false');
      });
      // Time for the answer to reach the page.
      await delay(50);
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
      expect(button).toHaveFocus();
    });

    it('does not name them after a meal was added by hand to a week where nothing was copied', async () => {
      serveMeals([oatmeal, lunch]);
      dropDuringFirstMeal({ saved: false });
      const page = await copyWeek();
      expect(await screen.findByText('Failed to copy the week')).toBeInTheDocument();
      await waitFor(() => {
        expect(window.localStorage).toHaveLength(0);
      });

      created.push({ ...oatmeal, date: '2020-01-22', clientRequestId: 'by-hand' });
      await reopen(page);
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
    });

    it('keeps naming one of two equal meals after the other was added by hand', async () => {
      const equal = { ...oatmeal, date: '2020-01-17' };
      serveMeals([oatmeal, { ...equal, id: 'meal-2' }, { ...equal, id: 'meal-3' }]);
      refused.add('2020-01-24');
      await copyWeek('Copy the week before (3 meals)');
      expect(await screen.findByText('2 meals were not copied')).toBeInTheDocument();

      refused.clear();
      const dialog = await openAction('Copy to days…');
      await userEvent.click(dialog.getByRole('button', { name: /24 January/ }));
      await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));

      expect(await screen.findByText('Meal copied to 1 day')).toBeInTheDocument();
      expect(screen.getByText('1 meal was not copied')).toBeInTheDocument();
    });

    it('does not name the meals of the try before while it copies again', async () => {
      serveMeals([oatmeal, lunch]);
      dropDuringFirstMeal({ saved: false });
      const week = watchWeek({ hold: true });
      await copyWeek();
      const button = screen.getByRole('button', { name: 'Copy the week before (2 meals)' });
      await waitFor(() => {
        expect(week.count).toBe(2);
        expect(button).toHaveAttribute('aria-disabled', 'false');
      });

      // The second try saves its first meal and is still on the second one.
      let finish: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        finish = resolve;
      });
      server.use(
        http.post(`${BASE}/api/v1/meals`, async ({ request }) => {
          const body = (await request.json()) as Body;
          if (body.date === '2020-01-24') await held;
          created.push(body);
          return HttpResponse.json('new', { status: 201 });
        }),
      );
      await userEvent.click(button);
      await waitFor(() => {
        expect(created).toHaveLength(1);
      });
      // Now the plan of the first try arrives, with the meal that the second one saved.
      week.release();

      expect(await screen.findByRole('button', { name: /Oatmeal/ })).toBeInTheDocument();
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
      finish();
      expect(await screen.findByText('2 meals copied')).toBeInTheDocument();
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
    });

    it('does not name a meal again that was added by hand and deleted', async () => {
      const meals = [oatmeal, { ...oatmeal, id: 'meal-2', date: '2020-01-17' }];
      serveMeals(meals);
      server.use(
        http.delete(`${BASE}/api/v1/meals/:id`, ({ params }) => {
          created.splice(Number(String(params.id).slice(1)), 1);
          return new HttpResponse(null, { status: 204 });
        }),
      );
      refused.add('2020-01-24');
      await copyWeek();
      expect(await screen.findByText('1 meal was not copied')).toBeInTheDocument();

      // By hand: the meal that was copied, once more on the missing day.
      refused.clear();
      const dialog = await openAction('Copy to days…');
      await userEvent.click(dialog.getByRole('button', { name: /24 January/ }));
      await userEvent.click(dialog.getByRole('button', { name: 'Copy' }));
      await waitFor(() => {
        expect(screen.queryByText('1 meal was not copied')).not.toBeInTheDocument();
      });

      const cards = screen.getAllByRole('button', { name: /Oatmeal/ });
      expect(cards).toHaveLength(2);
      for (const added of cards.slice(1)) await userEvent.click(added);
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      await userEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
      );

      await waitFor(() => {
        expect(screen.getAllByRole('button', { name: /Oatmeal/ })).toHaveLength(1);
      });
      expect(screen.queryByText(/not copied/)).not.toBeInTheDocument();
    });
  });

  it('is not offered in a week that has a meal', async () => {
    serveMeals([oatmeal, { ...oatmeal, id: 'meal-2', date: '2020-01-22' }]);
    renderCalendar('/calendar?view=week&date=2020-01-22');

    expect(await screen.findByRole('button', { name: /Oatmeal/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /week before/ })).not.toBeInTheDocument();
  });
});

describe('moving a meal', () => {
  async function moved(change: (dialog: Awaited<ReturnType<typeof openAction>>) => Promise<void>) {
    let sent: unknown;
    serveMeals([oatmeal]);
    server.use(
      http.put(`${BASE}/api/v1/meals/:id`, async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Move to…');
    expect(dialog.getByRole('button', { name: 'Move' })).toBeDisabled();
    await change(dialog);
    await userEvent.click(dialog.getByRole('button', { name: 'Move' }));
    expect(await screen.findByText('Meal moved')).toBeInTheDocument();
    return sent;
  }

  it('to another slot drops the time of the old one', async () => {
    const sent = await moved(async (dialog) => {
      await userEvent.selectOptions(dialog.getByLabelText('Meal Type'), 'Lunch');
    });

    expect(sent).toEqual({
      date: '2020-01-15',
      mealSlotId: LUNCH,
      recipeId: 'recipe-1',
      servings: 1.5,
      notes: 'with nuts',
      mealTime: null,
      sequenceOrder: null,
    });
  });

  it('leaves the focus on the date heading, as the meal is gone from its old place', async () => {
    const meal = { ...oatmeal };
    serveMeals([meal]);
    server.use(
      http.put(`${BASE}/api/v1/meals/:id`, async ({ request }) => {
        meal.date = ((await request.json()) as Body).date;
        // From now on the plan loads slowly: the dialog must not close before it.
        server.use(
          http.get(`${BASE}/api/v1/meals`, async () => {
            await delay(150);
            return HttpResponse.json([meal]);
          }),
        );
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderCalendar('/calendar?view=week&date=2020-01-15');
    const dialog = await openAction('Move to…');
    await userEvent.click(dialog.getByRole('button', { name: /15 Jan 2020/ }));
    await userEvent.click(await screen.findByRole('button', { name: /17 January/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Move' }));

    expect(await screen.findByText('Meal moved')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Week of/ })).toHaveFocus();
    });
  });

  it('to another day keeps its slot and time', async () => {
    const sent = await moved(async (dialog) => {
      await userEvent.click(dialog.getByRole('button', { name: /15 Jan 2020/ }));
      await userEvent.click(await screen.findByRole('button', { name: /17 January/ }));
    });

    expect(sent).toMatchObject({
      date: '2020-01-17',
      mealSlotId: BREAKFAST,
      mealTime: '08:15:00',
    });
  });
});
