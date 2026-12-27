import { format, subDays } from 'date-fns';

import { test, expect } from './fixtures';
import { DashboardPage, GoalsSettingsPage } from './pages';
import { ensureDailyGoal, seedGoals } from './utils/seed';

const daysAgo = (days: number) => format(subDays(new Date(), days), 'yyyy-MM-dd');

test.describe('Dashboard', () => {
  test('shows the today hero and quick actions on load', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(dashboard.heading).toBeVisible();
    await expect(dashboard.logWaterButton).toBeVisible();
    await expect(dashboard.planMealButton).toBeVisible();
  });

  test('each figure of the summary appears once, and meals follow it', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    // The macros show only with goals.
    await seedGoals(page, { planStartDate: daysAgo(10) });
    await page.reload();

    for (const name of ['Calories', 'Water', 'Weight', 'Macros', 'Meals']) {
      await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(1);
    }
  });

  test('water summary and week review card are visible', async ({ page }) => {
    await ensureDailyGoal(page);
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(dashboard.waterProgress).toBeVisible();
    await expect(page.getByText('Last 7 days', { exact: true })).toBeVisible();
  });

  test('the calories card switches to the month and keeps it after a reload', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.monthToggle.click();
    await expect(page.getByText('Last 30 days', { exact: true })).toBeVisible();

    await page.reload();
    await expect(dashboard.monthToggle).toBeChecked();
  });

  test('the subtitle shows the week of the plan when goals have a start date', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    // Ten days back is in week 2 whatever the time zone.
    await seedGoals(page, { planStartDate: daysAgo(10) });
    await page.reload();

    await expect(dashboard.planWeek(2)).toBeVisible();
  });

  test('a start date edited in goals settings changes the week on Today', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    const goals = new GoalsSettingsPage(page);
    await dashboard.goto();
    await seedGoals(page, { planStartDate: daysAgo(10) });

    await goals.goto();
    await goals.saveStartDate(daysAgo(24));
    await expect(goals.savedToast).toBeVisible();
    await dashboard.goto();

    await expect(dashboard.planWeek(4)).toBeVisible();
  });

  test('the "Open meal plan" link on the Meals card opens the calendar', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(page.getByRole('heading', { name: 'Meals', level: 2 })).toBeVisible();
    await dashboard.fullPlanLink.click();
    await expect(page).toHaveURL('/diet-planner/calendar');
  });

  test('"Log water" opens the amount popover on the same page', async ({ page }) => {
    await ensureDailyGoal(page);
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.logWaterButton.click();
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
    await expect(page).toHaveURL('/diet-planner');
  });

  test('"Plan a meal" opens the meal form sheet', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.planMealButton.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
