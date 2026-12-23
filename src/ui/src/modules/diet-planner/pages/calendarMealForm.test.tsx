/**
 * What the Calendar page sends when a meal is added or edited, through the real MealForm.
 */
import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';
const SLOT_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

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
  await userEvent.click(await screen.findByRole('button', { name: 'Oatmeal' }));
  await userEvent.click(screen.getByRole('button', { name: 'meal_form.add_btn' }));

  await waitFor(() => {
    expect(sent).toBeDefined();
  });
  return sent;
}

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
