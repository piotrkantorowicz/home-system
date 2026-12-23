import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

vi.mock('@shared/context/ToastContext', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const goals = vi.hoisted(() => ({ data: null as null | { planStartDate: string } }));
vi.mock('@modules/diet-planner/api/hooks/useGoals', () => ({
  useGoals: () => goals,
}));

const createMeal = vi.hoisted(() => vi.fn());
vi.mock('@modules/diet-planner/api/hooks/useMeals', () => ({
  useMeals: () => ({ data: [], isLoading: false }),
  useNutritionSummary: () => ({ data: [] }),
  useCreateMeal: () => ({ mutateAsync: createMeal, isPending: false }),
}));

vi.mock('@modules/diet-planner/components/dashboard/TodayKpis', () => ({
  TodayKpis: () => <div data-testid="today-kpis" />,
}));
vi.mock('@modules/diet-planner/components/dashboard/TodaySummary', () => ({
  TodaySummary: () => <div data-testid="today-summary" />,
}));
vi.mock('@modules/diet-planner/components/dashboard/TodayMeals', () => ({
  TodayMeals: () => <div data-testid="today-meals" />,
}));
vi.mock('@modules/diet-planner/components/dashboard/WeekReviewCard', () => ({
  WeekReviewCard: () => <div data-testid="week-review" />,
}));
vi.mock('@modules/diet-planner/components/diet-plans/MealForm', () => ({
  MealForm: ({ onSubmit }: { onSubmit: (data: { mealTime: string }) => void }) => (
    <button
      type="button"
      onClick={() => {
        onSubmit({ mealTime: '10:45' });
      }}
    >
      submit-meal
    </button>
  ),
}));
vi.mock('@modules/diet-planner/components/settings', () => ({
  GoalsForm: () => null,
}));

describe('Dashboard', () => {
  it('renders the Today screen with the summary, meals and week review', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'dashboard.today_title' })).toBeInTheDocument();
    expect(screen.getByTestId('today-summary')).toBeInTheDocument();
    expect(screen.getByTestId('today-meals')).toBeInTheDocument();
    expect(screen.getByTestId('week-review')).toBeInTheDocument();
  });

  it('sends the meal time entered in the form', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'submit-meal' }));

    expect(createMeal).toHaveBeenCalledWith({ mealTime: '10:45', sequenceOrder: null });
  });

  it('adds the week of the plan to the subtitle only when a start date exists', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    const renderDashboard = () =>
      render(
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>,
      );

    const without = renderDashboard();
    expect(screen.queryByText(/dashboard\.plan_week/)).not.toBeInTheDocument();
    without.unmount();

    goals.data = { planStartDate: '2026-01-01' };
    renderDashboard();
    expect(screen.getByText(/dashboard\.plan_week/)).toBeInTheDocument();
  });
});
