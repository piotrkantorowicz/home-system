import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { format } from 'date-fns';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, it, expect, vi } from 'vitest';

import type { ComponentType } from 'react';

import { HouseholdWrapper } from '@/test/utils/householdWrapper';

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
const meals = vi.hoisted(() => ({
  data: [] as { date: string; mealSlotId: string }[],
  isPending: false,
}));
vi.mock('@modules/diet-planner/api/hooks/useMeals', () => ({
  useMeals: () => meals,
  useNutritionSummary: () => ({ data: [] }),
  useCreateMeal: () => ({ mutateAsync: createMeal, isPending: false }),
}));

vi.mock('@modules/diet-planner/api/hooks/useMealSchedule', () => ({
  useMealSchedule: () => ({
    data: {
      slots: [
        { id: 'lunch', name: 'Lunch', defaultTime: '12:00:00', sortOrder: 0 },
        { id: 'dinner', name: 'Dinner', defaultTime: '12:00:00', sortOrder: 1 },
      ],
    },
  }),
}));
vi.mock('@modules/diet-planner/components/dashboard/LogWaterButton', () => ({
  LogWaterButton: ({ date }: { date: string }) => <button type="button">{`water ${date}`}</button>,
}));
vi.mock('@modules/diet-planner/components/dashboard/TodaySummary', () => ({
  TodaySummary: () => <div data-testid="today-summary" />,
}));
vi.mock('@modules/diet-planner/components/dashboard/TodayMeals', () => ({
  TodayMeals: ({ canPlan, canLog }: { canPlan: boolean; canLog: boolean }) => (
    <div data-testid="today-meals">{`plan ${String(canPlan)}, log ${String(canLog)}`}</div>
  ),
}));
vi.mock('@modules/diet-planner/components/dashboard/WeekReviewCard', () => ({
  WeekReviewCard: () => <div data-testid="week-review" />,
}));
vi.mock('@modules/diet-planner/components/diet-plans/MealForm', () => ({
  MealForm: ({
    onSubmit,
    onClose,
    initialMealSlotId,
  }: {
    initialMealSlotId?: string;
    onSubmit: (data: { mealTime: string }) => void;
    onClose: () => void;
  }) => (
    <>
      <input aria-label="meal-notes" />
      <output aria-label="meal-slot">{initialMealSlotId}</output>
      <button type="button" onClick={onClose}>
        close-meal
      </button>
      <button
        type="button"
        onClick={() => {
          onSubmit({ mealTime: '10:45' });
        }}
      >
        submit-meal
      </button>
    </>
  ),
}));
vi.mock('@modules/diet-planner/components/settings', () => ({
  GoalsForm: () => null,
}));

function renderDashboard(Dashboard: ComponentType, myRole = 'Owner') {
  return render(
    <HouseholdWrapper myRole={myRole}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </HouseholdWrapper>,
  );
}

describe('Dashboard', () => {
  afterEach(() => {
    meals.data = [];
    meals.isPending = false;
  });

  it('renders the Today screen with the summary, meals and week review', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    renderDashboard(Dashboard);

    expect(screen.getByRole('heading', { name: 'dashboard.today_title' })).toBeInTheDocument();
    expect(screen.getByTestId('today-summary')).toBeInTheDocument();
    expect(screen.getByTestId('today-meals')).toBeInTheDocument();
    expect(screen.getByTestId('week-review')).toBeInTheDocument();
  });

  it('opens the meal form on a slot of today that is still free', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    // Both slots are at the same time, so only the meal decides, whatever the clock says.
    meals.data = [{ date: format(new Date(), 'yyyy-MM-dd'), mealSlotId: 'lunch' }];
    renderDashboard(Dashboard);

    expect(screen.getByRole('status', { name: 'meal-slot' })).toHaveTextContent('dinner');
  });

  it('suggests no slot while the meals of today are not known', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    meals.isPending = true;
    renderDashboard(Dashboard);

    expect(screen.getByRole('status', { name: 'meal-slot' })).toBeEmptyDOMElement();
  });

  it('sends the meal time entered in the form', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    renderDashboard(Dashboard);

    await userEvent.click(screen.getByRole('button', { name: 'submit-meal' }));

    expect(createMeal).toHaveBeenCalledWith({ mealTime: '10:45', sequenceOrder: null });
  });

  it('starts with an empty meal form each time it opens', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    renderDashboard(Dashboard);
    const open = screen.getByRole('button', { name: 'dashboard.plan_meal' });

    await userEvent.click(open);
    await userEvent.type(screen.getByLabelText('meal-notes'), 'left over');
    expect(screen.getByLabelText('meal-notes')).toHaveValue('left over');
    await userEvent.click(screen.getByRole('button', { name: 'close-meal' }));
    await userEvent.click(open);

    expect(screen.getByLabelText('meal-notes')).toHaveValue('');
  });

  it('adds the week of the plan to the subtitle only when a start date exists', async () => {
    const Dashboard = (await import('./Dashboard')).default;
    const without = renderDashboard(Dashboard);
    expect(screen.queryByText(/dashboard\.plan_week/)).not.toBeInTheDocument();
    without.unmount();

    goals.data = { planStartDate: '2026-01-01' };
    renderDashboard(Dashboard);
    expect(screen.getByText(/dashboard\.plan_week/)).toBeInTheDocument();
  });

  it.each([
    ['Child', true],
    ['Guest', false],
  ])('offers a %s to plan a meal: %s', async (role, offered) => {
    const Dashboard = (await import('./Dashboard')).default;
    renderDashboard(Dashboard, role);

    expect(screen.queryAllByRole('button', { name: 'dashboard.plan_meal' })).toHaveLength(
      offered ? 1 : 0,
    );
    expect(screen.getByTestId('today-meals')).toHaveTextContent(
      `plan ${String(offered)}, log ${String(offered)}`,
    );
    expect(screen.getByRole('button', { name: /^water \d{4}-\d\d-\d\d$/ })).toBeInTheDocument();
  });
});
