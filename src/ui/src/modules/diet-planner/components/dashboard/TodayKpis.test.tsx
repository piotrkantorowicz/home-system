import { iso } from '@modules/diet-planner/utils/weekHistory';
import { render, screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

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
});
