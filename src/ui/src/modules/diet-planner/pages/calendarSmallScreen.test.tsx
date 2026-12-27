/**
 * Calendar: a phone or a tablet shows three days of the week at once, today among them (#931).
 */
import { dietPlannerModule } from '@modules/diet-planner';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

import { HouseholdWrapper } from '../../../test/utils/householdWrapper';
import { createWrapper } from '../../../test/utils/queryWrapper';

import Calendar from './Calendar';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

let compact = true;

beforeAll(() => {
  initI18n([dietPlannerModule]);
  // jsdom has no layout, so it does not implement this.
  Element.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: compact && query.includes('64rem'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

beforeEach(() => {
  compact = true;
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

/** `day` is in the week of Monday 21 December 2026. */
async function openWeek(day: number) {
  vi.setSystemTime(new Date(2026, 11, day, 12));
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
  await screen.findByRole('grid');
}

const days = () =>
  within(screen.getByRole('grid'))
    .getAllByRole('columnheader')
    .map((header) => /\d+/.exec(header.textContent)?.[0]);

describe('Calendar on a small screen', () => {
  it.each([
    [21, ['21', '22', '23']],
    [25, ['25', '26', '27']],
    [26, ['25', '26', '27']],
    [27, ['25', '26', '27']],
  ])('shows today on opening on the %ith', async (day, shown) => {
    await openWeek(day);

    expect(days()).toEqual(shown);
    expect(screen.getByText(/· today$/)).toBeInTheDocument();
  });

  it('steps through the days with the arrows and comes back to today', async () => {
    const user = userEvent.setup();
    await openWeek(24);
    expect(days()).toEqual(['24', '25', '26']);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Dec 27');
    expect(days()).toEqual(['25', '26', '27']);

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Dec 28');
    expect(days()).toEqual(['28', '29', '30']);

    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await screen.findByText('Dec 27');
    expect(days()).toEqual(['25', '26', '27']);

    await user.click(screen.getByRole('button', { name: 'Today' }));
    await screen.findByText('Dec 24 · today');
    expect(days()).toEqual(['24', '25', '26']);
  });

  it('names the days it shows', async () => {
    await openWeek(24);

    expect(screen.getByRole('heading', { name: /^24\sDec\s–\s26\sDec$/ })).toBeInTheDocument();
  });

  it('adds a meal on a day that is shown', async () => {
    const user = userEvent.setup();
    await openWeek(24);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Dec 27');

    const [headerButton] = screen.getAllByRole('button', { name: 'Add meal' });
    if (!headerButton) throw new Error('No button to add a meal');
    await user.click(headerButton);

    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('button', { name: /\b25\b/ })).toBeInTheDocument();
  });

  it('shows the whole week on a wide screen', async () => {
    compact = false;
    await openWeek(24);

    expect(days()).toEqual(['21', '22', '23', '24', '25', '26', '27']);
    expect(screen.getByRole('button', { name: 'This week' })).toBeInTheDocument();
  });
});
