import { lastDates } from '@modules/diet-planner/utils/waterHistory';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { act, render, renderHook, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { WeightSummary } from './WeightSummary';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const URL = 'http://localhost:5050/api/v1/weight-entries';
const today = iso(new Date());
const [yesterday = today] = lastDates(today, 2);

function renderWeights(...weights: [string, number][]) {
  server.use(
    http.get(URL, () =>
      HttpResponse.json(
        weights.map(([date, weightKg]) => ({ id: date, date, weightKg, createdAt: date })),
      ),
    ),
  );
  render(<WeightSummary date={today} />, { wrapper: createWrapper() });
}

describe('WeightSummary', () => {
  it('shows the latest weight and its change this week with an arrow', async () => {
    renderWeights([yesterday, 81], [today, 80.4]);

    expect(await screen.findByText('80.4 kg')).toBeInTheDocument();
    const change = screen.getByText('−0.6 kg');
    expect(change.querySelector('svg')).toHaveClass('lucide-arrow-down-right');
    expect(screen.getByText('dashboard.weight_this_week')).toBeInTheDocument();
  });

  it('converts the change to lb before rounding it', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weightUnit', 'lb');
    });
    try {
      renderWeights([yesterday, 80], [today, 80.25]);
      // 0.25 kg is 0.55 lb; rounded to 0.3 kg first it would read 0.7 lb.
      expect(await screen.findByText('+0.6 lb')).toBeInTheDocument();
    } finally {
      act(__resetPreferences);
    }
  });

  it('shows a change that rounds to zero without an arrow', async () => {
    renderWeights([yesterday, 80], [today, 79.96]);

    expect((await screen.findByText('±0 kg')).querySelector('svg')).toBeNull();
  });

  it('says when a single weight was logged', async () => {
    renderWeights([today, 81.4]);

    expect(await screen.findByText('81.4 kg')).toBeInTheDocument();
    expect(screen.getByText('dashboard.weight_logged_on')).toBeInTheDocument();
    expect(screen.queryByText('dashboard.weight_this_week')).not.toBeInTheDocument();
  });

  it('shows a dash without entries', async () => {
    renderWeights();

    expect(await screen.findByText('—')).toBeInTheDocument();
  });

  it('offers a retry when the weight did not load', async () => {
    server.use(http.get(URL, () => new HttpResponse(null, { status: 500 })));
    render(<WeightSummary date={today} />, { wrapper: createWrapper() });

    expect(
      await screen.findByRole('button', { name: /load_error.retry: dashboard.weight_title/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
  });
});
