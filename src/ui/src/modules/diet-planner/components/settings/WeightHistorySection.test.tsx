import { QueryClient } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { queryKeys } from '../../api/queryKeys';
import { lastDaysRange } from '../../utils/lastDaysRange';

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

describe('WeightHistorySection progress', () => {
  const API = 'http://localhost:5050/api/v1';
  const daysAgo = (days: number) => lastDaysRange(days).from;
  const entry = (days: number, weightKg: number) => ({
    id: String(days),
    date: daysAgo(days),
    weightKg,
    createdAt: '2026-01-01T00:00:00Z',
  });

  it('is measured from the plan start in every chart range', async () => {
    const entries = [entry(200, 100), entry(60, 90), entry(10, 85)];
    const asked: (string | null)[] = [];
    server.use(
      http.get(`${API}/profile`, () => HttpResponse.json({ targetWeightKg: 70 })),
      http.get(`${API}/goals`, () => HttpResponse.json({ planStartDate: daysAgo(100) })),
      http.get(`${API}/weight-entries`, ({ request }) => {
        const from = new URL(request.url).searchParams.get('from');
        asked.push(from);
        return HttpResponse.json(entries.filter((e) => from === null || e.date >= from));
      }),
    );
    render(<WeightHistorySection />, { wrapper: createWrapper() });

    // 100 kg at the plan start, 85 kg now, 70 kg target.
    expect(await screen.findByText('50% complete')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: '30d' }));
    await vi.waitFor(() => {
      expect(asked).toContain(daysAgo(30));
    });

    expect(screen.getByText('50% complete')).toBeInTheDocument();
  });

  function serveProgress() {
    server.use(
      http.get(`${API}/profile`, () => HttpResponse.json({ targetWeightKg: 70 })),
      http.get(`${API}/weight-entries`, () => HttpResponse.json([entry(60, 100), entry(10, 85)])),
    );
  }

  const failGoals = () =>
    http.get(`${API}/goals`, () => HttpResponse.json({ title: 'down' }, { status: 500 }));

  it('keeps the card when a later refetch of the goals fails', async () => {
    serveProgress();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<WeightHistorySection />, { wrapper: createWrapper(client) });
    expect(await screen.findByText('50% complete')).toBeInTheDocument();

    server.use(failGoals());
    await act(async () => {
      await client.refetchQueries({ queryKey: queryKeys.goals.detail() });
      // TanStack Query tells the component in a later task.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(client.getQueryState(queryKeys.goals.detail())?.status).toBe('error');

    expect(screen.getByText('50% complete')).toBeInTheDocument();
  });

  it('shows the progress of a person with no saved goals', async () => {
    serveProgress();
    server.use(http.get(`${API}/goals`, () => HttpResponse.json(null)));
    render(<WeightHistorySection />, { wrapper: createWrapper() });

    expect(await screen.findByText('50% complete')).toBeInTheDocument();
  });

  /** Fails the all-entries request, and the chart's too when `chartFails`, until `recover`. */
  function serveFailingEntries(chartFails: boolean) {
    serveProgress();
    let failing = true;
    server.use(
      http.get(`${API}/goals`, () => HttpResponse.json(null)),
      http.get(`${API}/weight-entries`, ({ request }) => {
        const all = !new URL(request.url).searchParams.has('from');
        return failing && (all || chartFails)
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json([entry(60, 100), entry(10, 85)]);
      }),
    );
    return () => {
      failing = false;
    };
  }

  it.each([
    ['the chart and the progress', true],
    ['the progress only', false],
  ])('brings the card back with one Retry when %s did not load', async (_case, chartFails) => {
    const recover = serveFailingEntries(chartFails);
    render(<WeightHistorySection />, { wrapper: createWrapper() });
    const retry = await screen.findByRole('button', { name: /retry/i });
    expect(screen.queryByText('50% complete')).not.toBeInTheDocument();

    recover();
    await userEvent.click(retry);

    expect(await screen.findByText('50% complete')).toBeInTheDocument();
  });

  it('keeps the card without an error when a later refetch of all entries fails', async () => {
    const recover = serveFailingEntries(false);
    recover();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<WeightHistorySection />, { wrapper: createWrapper(client) });
    expect(await screen.findByText('50% complete')).toBeInTheDocument();

    server.use(http.get(`${API}/weight-entries`, () => new HttpResponse(null, { status: 500 })));
    await act(async () => {
      await client.refetchQueries({ queryKey: queryKeys.weightEntries.list({}), exact: true });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(client.getQueryState(queryKeys.weightEntries.list({}))?.status).toBe('error');

    expect(screen.getByText('50% complete')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
  });

  it('shows no progress when the goals never loaded', async () => {
    serveProgress();
    server.use(failGoals());
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<WeightHistorySection />, { wrapper: createWrapper(client) });

    // The entry list shows that the weights have arrived.
    expect(await screen.findByText('85.0 kg')).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(client.getQueryState(queryKeys.goals.detail())?.status).toBe('error');
    });

    expect(screen.queryByText(/% complete/)).not.toBeInTheDocument();
  });
});
