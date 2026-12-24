import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { WeightHistorySection } from './WeightHistorySection';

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

// The list and the chart share one query, so its parameters are the range of both.
function captureRanges(): string[] {
  const ranges: string[] = [];
  server.use(
    http.get('http://localhost:5050/api/v1/weight-entries', ({ request }) => {
      const params = new URL(request.url).searchParams;
      ranges.push(`${params.get('from') ?? ''}..${params.get('to') ?? ''}`);
      return HttpResponse.json([]);
    }),
  );
  return ranges;
}

describe('WeightHistorySection range', () => {
  afterEach(restoreClock);

  it.each([
    ['90d', '2026-07-15T00:30:00+02:00', '2026-04-16..2026-07-15'],
    ['30d', '2026-07-15T00:30:00+02:00', '2026-06-15..2026-07-15'],
    ['1y', '2026-07-15T00:30:00+02:00', '2025-07-15..2026-07-15'],
    // The day the clocks go forward, and a range that reaches back across it.
    ['30d', '2026-03-29T00:30:00+01:00', '2026-02-27..2026-03-29'],
    ['30d', '2026-04-10T01:30:00+02:00', '2026-03-11..2026-04-10'],
    // The day the clocks go back, and a range that reaches back across it.
    ['30d', '2026-10-25T00:30:00+02:00', '2026-09-25..2026-10-25'],
    ['30d', '2026-11-10T01:30:00+01:00', '2026-10-11..2026-11-10'],
  ])('asks for the %s of local days up to today at %s', async (tab, now, expected) => {
    pinClock(now);
    const ranges = captureRanges();
    render(<WeightHistorySection />, { wrapper: createWrapper() });

    await userEvent.click(screen.getByRole('tab', { name: tab }));

    await vi.waitFor(() => {
      expect(ranges).toContain(expected);
    });
  });

  it('starts on the right day when the same time of day does not exist on it', async () => {
    // Nuuk skipped 23:00 to midnight on 29 March 2025.
    pinClock('2026-03-29T23:00:00-01:00', 'America/Nuuk');
    const ranges = captureRanges();
    render(<WeightHistorySection />, { wrapper: createWrapper() });

    await userEvent.click(screen.getByRole('tab', { name: '1y' }));

    await vi.waitFor(() => {
      expect(ranges).toContain('2025-03-29..2026-03-29');
    });
  });
});
