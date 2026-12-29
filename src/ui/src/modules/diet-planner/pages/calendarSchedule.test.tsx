/** #959: what the calendar offers without meal times, and whose times the dialog saves. */
import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';

import type { HouseholdMember } from '@modules/household';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';
const SCHEDULE = `${BASE}/api/v1/meal-schedule`;

const member = (personId: string, role: 'Owner' | 'Adult' | 'Child', isManaged: boolean) => ({
  personId,
  displayName: personId,
  avatarUrl: null,
  role,
  nickname: null,
  isManaged,
  pendingEmail: null,
  awaitsAcceptance: false,
});
const members: HouseholdMember[] = [
  member('person-1', 'Owner', false),
  member('kid-1', 'Child', true),
  member('adult-2', 'Adult', false),
];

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

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: null }) }));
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

/** Only the caller has meal times. */
function onlyMyTimes() {
  server.use(
    http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json([])),
    http.get(SCHEDULE, ({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.has('personId')
          ? null
          : { id: 's', slots: [{ id: 'mine', name: 'Mine', defaultTime: '07:00', sortOrder: 0 }] },
      ),
    ),
  );
}

function renderCalendar(url: string, myRole = 'Owner') {
  const router = createMemoryRouter([{ path: '/calendar', element: <Calendar /> }], {
    initialEntries: [url],
  });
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

describe('Calendar — member without meal times', () => {
  it.each(['week', 'day'])('sets up a managed child their own times from %s view', async (view) => {
    onlyMyTimes();
    let saved: { personId: string | null; body: unknown } | undefined;
    server.use(
      http.put(SCHEDULE, async ({ request }) => {
        saved = {
          personId: new URL(request.url).searchParams.get('personId'),
          body: await request.json(),
        };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderCalendar(`/calendar?view=${view}&person=kid-1`);

    expect(await screen.findByText('meal_schedule.missing_managed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'meal_form.configure_schedule' }));

    const name = await screen.findByPlaceholderText('meal_schedule.slot_name');
    expect(name).toHaveValue('');
    await userEvent.type(name, 'Lunch');
    await userEvent.type(screen.getByLabelText('meal_schedule.slot_time'), '12:00');
    await userEvent.click(screen.getByRole('button', { name: 'meal_schedule.save_btn' }));

    await waitFor(() => {
      expect(saved).toEqual({
        personId: 'kid-1',
        body: { slots: [{ id: null, name: 'Lunch', defaultTime: '12:00' }] },
      });
    });
  });

  it.each(['week', 'day'])('tells that another adult sets their own up (%s)', async (view) => {
    onlyMyTimes();
    renderCalendar(`/calendar?view=${view}&person=adult-2`);

    expect(await screen.findByText('meal_schedule.missing_other')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'meal_form.configure_schedule' }),
    ).not.toBeInTheDocument();
  });

  it('offers a child no way to set up another child', async () => {
    onlyMyTimes();
    renderCalendar('/calendar?person=kid-1', 'Child');

    expect(await screen.findByText('meal_schedule.missing_managed_readonly')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'meal_form.configure_schedule' }),
    ).not.toBeInTheDocument();
  });

  it('links the caller to their own settings', async () => {
    server.use(http.get(SCHEDULE, () => HttpResponse.json(null)));
    renderCalendar('/calendar');

    expect(
      await screen.findByRole('link', { name: 'meal_form.configure_schedule' }),
    ).toHaveAttribute('href', '/diet-planner/profile?section=meal-schedule');
  });
});
