/** #997: the week plan asks to set up goals only when it knows there are none. */
import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';

import { server } from '@/test/mocks/server';

const BASE = 'http://localhost:5050';
const PROMPT = 'nutrition_summary.goals_cta_title';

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

function renderWeek() {
  server.use(
    http.get(`${BASE}/api/v1/meals`, () => HttpResponse.json([])),
    http.get(`${BASE}/api/v1/meal-schedule`, () =>
      HttpResponse.json({
        id: 's',
        slots: [{ id: 'a', name: 'Lunch', defaultTime: '12:00', sortOrder: 0 }],
      }),
    ),
  );
  const router = createMemoryRouter([{ path: '/calendar', element: <Calendar /> }], {
    initialEntries: ['/calendar?view=week'],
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

describe('Calendar week view — goals prompt', () => {
  it('waits while the goals are loading', async () => {
    server.use(
      http.get(`${BASE}/api/v1/goals`, async () => {
        await delay('infinite');
        return HttpResponse.json(null);
      }),
    );
    renderWeek();

    expect(await screen.findByRole('grid')).toBeInTheDocument();
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument();
  });

  it('reports a failed load instead of asking', async () => {
    server.use(http.get(`${BASE}/api/v1/goals`, () => new HttpResponse(null, { status: 500 })));
    renderWeek();

    expect(await screen.findByRole('alert')).toHaveTextContent('common.load_error.server');
    expect(screen.queryByText(PROMPT)).not.toBeInTheDocument();
  });

  it('asks once it knows there are no goals', async () => {
    server.use(http.get(`${BASE}/api/v1/goals`, () => HttpResponse.json(null)));
    renderWeek();

    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
  });
});
