import { lastDates } from '@modules/diet-planner/utils/waterHistory';
import { iso } from '@modules/diet-planner/utils/weekHistory';
import { dismissSessionLost, setSessionLost, useSessionLost } from '@shared/auth/sessionLost';
import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TodayKpis } from './TodayKpis';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const BASE = 'http://localhost:5050';
const today = iso(new Date());
const goals = {
  id: 'g',
  dailyCalorieTarget: 2000,
  proteinGrams: 140,
  carbsGrams: null,
  fatGrams: null,
  fiberGrams: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: null,
};

const tile = (name: string) => within(screen.getByRole('group', { name }));
const water = () => tile('dashboard.water_title');
const day = (date: string, grams: number) => ({
  date,
  calories: 100,
  protein: grams,
  carbs: 0,
  fat: 0,
  fiber: 0,
});
const [yesterday = today] = lastDates(today, 2);

const waterConfig = { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true };

function mockWater(totalMl: number, config: object | null = waterConfig) {
  server.use(
    http.get(`${BASE}/api/v1/hydration/config`, () => HttpResponse.json(config)),
    http.get(`${BASE}/api/v1/hydration/intake`, () =>
      HttpResponse.json({ date: today, totalMl, entries: [] }),
    ),
  );
}

const mockWeights = (...weights: [string, number][]) => {
  server.use(
    http.get(`${BASE}/api/v1/weight-entries`, () =>
      HttpResponse.json(
        weights.map(([date, weightKg]) => ({ id: date, date, weightKg, createdAt: date })),
      ),
    ),
  );
};

const renderKpis = (week: ReturnType<typeof day>[] = []) =>
  render(<TodayKpis goals={goals} week={week} today={today} />, { wrapper: createWrapper() });

/** The arrow is the only svg in a delta pill. */
const arrowIn = (text: string) => screen.getByText(text).querySelector('svg');

describe('TodayKpis', () => {
  it('shows dashes and no deltas without data', async () => {
    server.use(
      http.get(`${BASE}/api/v1/weight-entries`, () => HttpResponse.json([])),
      http.get(`${BASE}/api/v1/hydration/intake`, () =>
        HttpResponse.json({ date: today, totalMl: 0, entries: [] }),
      ),
    );

    render(<TodayKpis goals={null} week={[]} today={today} />, { wrapper: createWrapper() });

    expect(await screen.findByText('dashboard.kpi_glasses')).toBeInTheDocument();
    for (const name of [
      'dashboard.kpi_left',
      'dashboard.goal_protein',
      'dashboard.water_title',
      'dashboard.kpi_weight',
    ]) {
      expect(tile(name).getByText('—')).toBeInTheDocument();
    }
    expect(screen.queryByText('dashboard.kpi_vs_yesterday')).not.toBeInTheDocument();
    expect(screen.queryByText('dashboard.kpi_this_week')).not.toBeInTheDocument();
  });

  it('shows calories left, protein against target and the latest weight', async () => {
    server.use(
      http.get(`${BASE}/api/v1/weight-entries`, () =>
        HttpResponse.json([{ id: '1', date: today, weightKg: 81.4, createdAt: today }]),
      ),
    );
    const week = [{ date: today, calories: 1358, protein: 96, carbs: 0, fat: 0, fiber: 0 }];

    render(<TodayKpis goals={goals} week={week} today={today} />, { wrapper: createWrapper() });

    expect(tile('dashboard.kpi_left').getByText('642')).toBeInTheDocument();
    expect(tile('dashboard.goal_protein').getByText('96')).toBeInTheDocument();
    expect(tile('dashboard.goal_protein').getByText('/ 140 g')).toBeInTheDocument();
    expect(await screen.findByText('81.4')).toBeInTheDocument();
    expect(screen.queryByText('dashboard.kpi_this_week')).not.toBeInTheDocument();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the intake without a target when no goal is saved', async () => {
    mockWater(800, null);
    renderKpis();

    expect(await water().findByText('hydration.no_goal')).toBeInTheDocument();
    expect(water().getByText('800')).toBeInTheDocument();
    expect(water().getByText('ml')).toBeInTheDocument();
    expect(water().queryByText('/ 2.5 L')).not.toBeInTheDocument();
    expect(water().queryByText('dashboard.kpi_glasses')).not.toBeInTheDocument();
  });

  it('shows the intake against the saved goal', async () => {
    mockWater(800);
    renderKpis();

    expect(await water().findByText('0.8')).toBeInTheDocument();
    expect(water().getByText('/ 2.5 L')).toBeInTheDocument();
    expect(water().getByText('dashboard.kpi_glasses')).toBeInTheDocument();
  });

  it('says "Behind" only when intake is under the pace for the time of day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 4, 18));
    mockWater(500);
    renderKpis();

    expect(await water().findByText('dashboard.kpi_behind')).toBeInTheDocument();
  });

  it('does not say "Behind" early in the day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 4, 8));
    mockWater(500);
    renderKpis();

    expect(await water().findByText('dashboard.kpi_glasses')).toBeInTheDocument();
    expect(water().queryByText('dashboard.kpi_behind')).not.toBeInTheDocument();
  });

  it('shows the goal as reached', async () => {
    mockWater(3000);
    renderKpis();

    expect(await water().findByText('dashboard.kpi_water_reached')).toBeInTheDocument();
  });

  it('shows neither intake nor target when tracking is off', async () => {
    mockWater(800, { dailyWaterTargetMl: 3000, glassSizeMl: 250, trackWaterIntake: false });
    renderKpis();

    expect(await water().findByText('dashboard.kpi_water_off')).toBeInTheDocument();
    expect(water().getByText('—')).toBeInTheDocument();
    expect(water().queryByText(/ L$/)).not.toBeInTheDocument();
  });

  it('prints no target while the config loads or after it fails', async () => {
    mockWater(800);
    server.use(
      http.get(`${BASE}/api/v1/hydration/config`, () =>
        HttpResponse.json({ title: 'x' }, { status: 500 }),
      ),
    );
    renderKpis();

    expect(water().queryByText('/ 2.5 L')).not.toBeInTheDocument();
    expect(await water().findByText('dashboard.kpi_load_error')).toBeInTheDocument();
    expect(water().queryByText('/ 2.5 L')).not.toBeInTheDocument();
  });

  it('lets a closed session dialog come back after Retry on the weight', async () => {
    server.use(
      http.get(`${BASE}/api/v1/weight-entries`, () => new HttpResponse(null, { status: 500 })),
    );
    const { result } = renderHook(() => useSessionLost());
    act(dismissSessionLost);
    renderKpis();
    await userEvent.click(await screen.findByRole('button', { name: /load_error.retry/ }));

    act(() => {
      setSessionLost(true);
    });
    expect(result.current).toBe(true);
    act(() => {
      setSessionLost(false);
    });
  });

  it('shows the protein and weight changes with an arrow', async () => {
    mockWeights([yesterday, 81], [today, 80.4]);
    renderKpis([day(yesterday, 80), day(today, 92)]);

    expect(arrowIn('+12 g')).toHaveClass('lucide-arrow-up-right');
    expect(screen.getByText('+12 g')).toHaveClass('text-good');
    expect(await screen.findByText('−0.6 kg')).toBeInTheDocument();
    expect(arrowIn('−0.6 kg')).toHaveClass('lucide-arrow-down-right');
  });

  it('converts the weight change to lb before rounding it', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weightUnit', 'lb');
    });
    try {
      mockWeights([lastDates(today, 7)[0] ?? today, 80], [today, 80.25]);
      render(<TodayKpis goals={goals} week={[]} today={today} />, { wrapper: createWrapper() });
      // 0.25 kg is 0.55 lb; rounded to 0.3 kg first it would read 0.7 lb.
      expect(await screen.findByText('+0.6 lb')).toBeInTheDocument();
    } finally {
      act(__resetPreferences);
    }
  });

  it('shows a change that rounds to zero without an arrow or colour', async () => {
    mockWeights([yesterday, 80], [today, 79.96]);
    renderKpis([day(yesterday, 80), day(today, 80.3)]);

    expect(arrowIn('±0 g')).toBeNull();
    expect(screen.getByText('±0 g')).not.toHaveClass('text-good');
    expect(await screen.findByText('±0 kg')).toBeInTheDocument();
    expect(arrowIn('±0 kg')).toBeNull();
  });

  it('names the target rather than repeating "Nothing logged" when nothing is eaten', () => {
    renderKpis();

    expect(tile('dashboard.kpi_left').getByText('dashboard.kpi_target')).toBeInTheDocument();
    expect(screen.queryByText('dashboard.nothing_logged')).not.toBeInTheDocument();
  });
});
