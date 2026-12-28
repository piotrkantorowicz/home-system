import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DaySummaryCard } from './DaySummaryCard';

import type { MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';

const intake = vi.hoisted(() => vi.fn(() => ({ data: { totalMl: 750 } })));
vi.mock('@modules/diet-planner/api/hooks/useHydration', () => ({
  useHydrationConfig: () => ({ data: null }),
  useWaterIntake: intake,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
    i18n: { language: 'pl' },
  }),
}));

describe('DaySummaryCard', () => {
  afterEach(__resetPreferences);

  it('follows the energy unit and the language', () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('energyUnit', 'kJ');
    });
    const eaten = {
      date: '2024-01-15',
      status: 'Done',
      calories: 500,
      protein: 4.54,
      carbs: 79.8,
      fat: 0,
      fiber: 0,
    };
    render(
      <DaySummaryCard
        date="2024-01-15"
        meals={[eaten as unknown as MealEntryDto]}
        goals={{
          dailyCalorieTarget: 2000,
          proteinGrams: 140,
          carbsGrams: null,
          fatGrams: null,
          fiberGrams: null,
        }}
      />,
    );

    expect(screen.getByTestId('day-summary-calories').parentElement).toHaveTextContent(
      /^2\s092 kJ$/,
    );
    expect(screen.getByText(/of_target/)).toHaveTextContent(/8\s368 kJ/);
    expect(screen.getByText('4,5 g')).toHaveTextContent('/ 140 g');
    expect(screen.getByText('80 g')).toBeInTheDocument();
  });

  it('queries water for the selected date instead of today', () => {
    render(<DaySummaryCard date="2024-01-15" meals={[]} goals={null} />);
    expect(intake).toHaveBeenCalledWith('2024-01-15');
    expect(screen.getByText('750 ml')).toBeInTheDocument();
  });

  it('shows no water progress when no goal is saved', () => {
    render(<DaySummaryCard date="2024-01-15" meals={[]} goals={null} />);
    expect(screen.queryByTestId('day-summary-water-bar')).not.toBeInTheDocument();
    expect(screen.queryByText(/2500/)).not.toBeInTheDocument();
  });
});
