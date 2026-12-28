import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { WeightLogForm } from './WeightLogForm';

import { server } from '@/test/mocks/server';
import { pinClock, restoreClock } from '@/test/utils/clock';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback: unknown) => (typeof fallback === 'string' ? fallback : key),
    i18n: { language: 'en' },
  }),
}));

vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

function capturePosts(): unknown[] {
  const posts: unknown[] = [];
  server.use(
    http.post('http://localhost:5050/api/v1/weight-entries', async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json({ id: 'w1', created: true });
    }),
  );
  return posts;
}

async function submitWeight() {
  await userEvent.type(screen.getByLabelText('weightHistory.form.weight'), '80');
  await userEvent.click(screen.getByRole('button', { name: 'Log weight' }));
}

describe('WeightLogForm dates', () => {
  beforeEach(() => {
    // 00:30 in Warsaw is still the previous day in UTC.
    pinClock('2026-07-15T00:30:00+02:00');
  });

  afterEach(restoreClock);

  it('starts with the local date and keeps it after a submit', async () => {
    expect(new Date().getTimezoneOffset()).toBe(-120);
    const posts = capturePosts();
    render(<WeightLogForm />, { wrapper: createWrapper() });
    const picker = screen.getByTestId('weight-date-picker');
    expect(picker).toHaveAttribute('data-value', '2026-07-15');
    expect(picker).toHaveAccessibleName('Date 15 Jul 2026');

    await submitWeight();

    await vi.waitFor(() => {
      expect(screen.getByLabelText('weightHistory.form.weight')).toHaveValue(null);
    });
    expect(posts).toEqual([{ date: '2026-07-15', weightKg: 80 }]);
    expect(picker).toHaveAttribute('data-value', '2026-07-15');
  });

  it('refuses the day after the local date while UTC is already there', async () => {
    // 20:30 in New York is already the next day in UTC.
    pinClock('2026-07-14T20:30:00-04:00', 'America/New_York');
    const posts = capturePosts();
    render(<WeightLogForm defaultDate="2026-07-15" />, { wrapper: createWrapper() });

    await submitWeight();

    expect(await screen.findByText('form_errors.date_future')).toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it('says that the date is required after the chosen day was picked again', async () => {
    const posts = capturePosts();
    render(<WeightLogForm />, { wrapper: createWrapper() });

    await userEvent.click(screen.getByTestId('weight-date-picker'));
    await userEvent.click(await screen.findByRole('button', { name: /15 July/ }));
    await submitWeight();

    expect(await screen.findByText('form_errors.required')).toBeInTheDocument();
    expect(posts).toEqual([]);
  });
});
