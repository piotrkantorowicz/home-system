import { usePreferences } from '@shared/hooks/usePreferences';
import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

import NutritionSummary from './NutritionSummary';

const useNutritionSummary = vi.fn<(p: { from: string; to: string }) => unknown>();

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key} ${JSON.stringify(opts)}` : key,
    i18n: { language: 'en' },
  }),
}));
const goals = { dailyCalorieTarget: 2000, proteinGrams: 140, carbsGrams: 240, fatGrams: 70 };
const useGoals = vi.fn<() => { data: typeof goals | null }>(() => ({ data: goals }));

vi.mock('@modules/diet-planner/api/hooks/useGoals', () => ({
  useGoals: () => useGoals(),
}));
vi.mock('@modules/diet-planner/api/hooks/useMeals', () => ({
  useNutritionSummary: (p: { from: string; to: string }) => useNutritionSummary(p),
}));

function day(date: string, calories: number, protein = 120) {
  return { date, calories, protein, carbs: 200, fat: 70, fiber: 25 };
}
const ok = (data: unknown[]) => ({ data, isLoading: false, isError: false });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 4, 12));
});
afterEach(() => {
  vi.useRealTimers();
  useGoals.mockReturnValue({ data: goals });
});

describe('NutritionSummary', () => {
  it('shows an empty state with no data', () => {
    useNutritionSummary.mockReturnValue(ok([]));
    render(<NutritionSummary />);
    expect(screen.getByText('nutrition_page.no_data')).toBeInTheDocument();
  });

  it('shows an error banner instead of the empty state and retries', async () => {
    const refetch = vi.fn();
    useNutritionSummary.mockReturnValue({
      data: undefined,
      isError: true,
      error: new Error('Failed to fetch nutrition summary'),
      refetch,
    });
    render(<NutritionSummary />);

    expect(screen.getByRole('alert')).toHaveTextContent('common.load_error.server');
    expect(screen.queryByText('nutrition_page.no_data')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'common.load_error.retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('states explicit denominators, goal statuses and logged totals', () => {
    useNutritionSummary.mockReturnValue(ok([day('2026-10-02', 1800), day('2026-10-03', 2400)]));
    render(<NutritionSummary />);

    expect(useNutritionSummary).toHaveBeenLastCalledWith({ from: '2026-09-28', to: '2026-10-04' });
    expect(screen.getByText('2 100 kcal')).toBeInTheDocument(); // average of 1800 and 2400
    expect(screen.getByText(/nutrition_page.logged_of.*"logged":2,"total":7/)).toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.protein_short.*"amount":"20 g"/)).toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.over_each.*"amount":"400 kcal"/)).toBeInTheDocument();

    const [, newest = document.body, older = document.body] = screen.getAllByRole('row');
    const rows = screen.getAllByRole('row');
    // header + 2 logged days, newest first
    expect(rows).toHaveLength(3);
    expect(within(newest).getByText('2 400 kcal')).toBeInTheDocument();
    expect(within(newest).getByText(/status_over.*"amount":"400 kcal"/)).toBeInTheDocument();
    expect(within(older).getByText(/status_under.*"amount":"200 kcal"/)).toBeInTheDocument();
  });

  it('leaves today out of the averages but keeps it in the rows', () => {
    useNutritionSummary.mockReturnValue(
      ok([day('2026-10-02', 1800), day('2026-10-03', 2400), day('2026-10-04', 3600, 10)]),
    );
    render(<NutritionSummary />);

    expect(screen.getByText('2 100 kcal')).toBeInTheDocument();
    expect(screen.getByText('120 g')).toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.logged_of.*"logged":3/)).toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.averages_note.*"count":2/)).toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.over_each.*"amount":"400 kcal"/)).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('3 600 kcal')).toBeInTheDocument();
  });

  it('shows dashes without claims about the goals when only today is logged', () => {
    useNutritionSummary.mockReturnValue(ok([day('2026-10-04', 3600)]));
    render(<NutritionSummary />);

    const tile = (label: string) => screen.getByText(label).parentElement;
    expect(tile('nutrition_page.avg_intake')).toHaveTextContent(/^nutrition_page.avg_intake—$/);
    expect(tile('nutrition_page.avg_protein')).toHaveTextContent(/^nutrition_page.avg_protein—$/);
    expect(tile('nutrition_page.over_days')).toHaveTextContent(/^nutrition_page.over_days—$/);
    expect(screen.queryByText('nutrition_page.macro_sentence_none')).not.toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.logged_of.*"logged":1/)).toBeInTheDocument();
    expect(screen.getByText(/nutrition_page.averages_note.*"count":0/)).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('3 600 kcal')).toBeInTheDocument();
  });

  it('still says there is no goal when only today is logged and none is set', () => {
    useGoals.mockReturnValue({ data: null });
    useNutritionSummary.mockReturnValue(ok([day('2026-10-04', 3600)]));
    render(<NutritionSummary />);

    expect(screen.getAllByText('nutrition_page.no_goal')).toHaveLength(3);
  });

  it('judges a daily row on the rounded calories, as the over count does', () => {
    // 2 060.4 is just past the 3% band; 2 060, which the bar and the tile use, is not.
    useNutritionSummary.mockReturnValue(ok([day('2026-10-03', 2060.4)]));
    render(<NutritionSummary />);

    const table = screen.getByRole('table');
    expect(within(table).getByText('nutrition_page.status_on_target')).toBeInTheDocument();
    expect(screen.getByText('nutrition_page.none_over')).toBeInTheDocument();
  });

  it('renders kcal-based macro shares for eaten and goal', () => {
    useNutritionSummary.mockReturnValue(ok([day('2026-10-03', 2000)]));
    render(<NutritionSummary />);
    // 120 g P / 200 g C / 70 g F -> 480 / 800 / 630 kcal = 25 / 42 / 33 %
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
  });

  it('keeps amounts in the tile hints on one line', () => {
    useNutritionSummary.mockReturnValue(ok([day('2026-10-03', 2400)]));
    render(<NutritionSummary />);

    const hint = screen.getByText(/nutrition_page.intake_over/).textContent;
    expect(hint).toContain('400\u00a0kcal');
    expect(hint).toContain('2\u00a0000\u00a0kcal');
  });

  it('lists each logged day with its totals for narrow screens, newest first', () => {
    useNutritionSummary.mockReturnValue(ok([day('2026-10-02', 1800), day('2026-10-03', 2400)]));
    render(<NutritionSummary />);

    const list = screen.getByRole('list', { name: 'nutrition_page.daily_breakdown' });
    const [newest = document.body, older = document.body] = within(list).getAllByRole('listitem');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(newest).getByText('2 400 kcal')).toBeInTheDocument();
    expect(within(newest).getByText(/status_over.*"amount":"400 kcal"/)).toBeInTheDocument();
    expect(newest).toHaveTextContent('nutrition_summary.protein 120');
    expect(newest).toHaveTextContent('nutrition_summary.carbs 200');
    expect(newest).toHaveTextContent('nutrition_summary.fat 70');
    expect(newest).toHaveTextContent('nutrition_summary.fiber 25');
    expect(within(older).getByText('1 800 kcal')).toBeInTheDocument();
  });

  it('heads the energy column with the preferred unit', () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('energyUnit', 'kJ');
    });
    useNutritionSummary.mockReturnValue(ok([day('2026-10-03', 2000)]));
    render(<NutritionSummary />);

    expect(screen.getByRole('columnheader', { name: 'kJ' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'kcal' })).not.toBeInTheDocument();
    act(() => {
      result.current.set('energyUnit', 'kcal');
    });
  });

  it('leaves the status out of a narrow row when there is no calorie goal', () => {
    useGoals.mockReturnValue({ data: null });
    useNutritionSummary.mockReturnValue(ok([day('2026-10-03', 2000)]));
    render(<NutritionSummary />);

    const list = screen.getByRole('list', { name: 'nutrition_page.daily_breakdown' });
    expect(within(list).queryByText('—')).not.toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('—')).toBeInTheDocument();
  });

  it('queries 30 and 90 days and pages beyond 31 rows', async () => {
    const dates = Array.from({ length: 40 }, (_, i) => `2026-09-${String(i + 1).padStart(2, '0')}`);
    useNutritionSummary.mockReturnValue(ok(dates.slice(0, 30).map((d) => day(d, 2000))));
    render(<NutritionSummary />);
    await userEvent.click(screen.getByRole('radio', { name: 'nutrition_page.range_30' }));
    expect(useNutritionSummary).toHaveBeenLastCalledWith({ from: '2026-09-05', to: '2026-10-04' });
    expect(screen.getAllByRole('row')).toHaveLength(27); // header + 26 logged days, no pagination

    const many = Array.from({ length: 45 }, (_, i) => {
      const d = new Date(2026, 9, 4 - i);
      return day(
        `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        2000,
      );
    });
    useNutritionSummary.mockReturnValue(ok(many));
    await userEvent.click(screen.getByRole('radio', { name: 'nutrition_page.range_90' }));
    expect(useNutritionSummary).toHaveBeenLastCalledWith({ from: '2026-07-07', to: '2026-10-04' });
    expect(screen.getAllByRole('row')).toHaveLength(32); // header + first page of 31
  });
});
