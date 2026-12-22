import { test, expect } from './fixtures';
import { DashboardPage } from './pages';

test.describe('Dashboard', () => {
  test('shows the today hero and quick actions on load', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(dashboard.heading).toBeVisible();
    await expect(dashboard.logWaterLink).toBeVisible();
    await expect(dashboard.logMealButton).toBeVisible();
  });

  test('the KPI row shows its four tiles', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    for (const name of [/calories (left|over)/i, 'Protein', 'Water', 'Weight']) {
      await expect(dashboard.kpiRow.getByRole('group', { name })).toBeVisible();
    }
  });

  test('water summary and week review card are visible', async ({ page }) => {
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
    // Mocked so the assertion does not depend on the worker user's saved goals.
    await page.route('**/api/v1/goals', (route) =>
      route.fulfill({
        json: {
          dailyCalorieTarget: 2000,
          planStartDate: new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10),
        },
      }),
    );
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(page.getByText(/week 2 of your plan/i)).toBeVisible();
  });

  test('the "Open meal plan" link on the Meals card opens the calendar', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await expect(page.getByRole('heading', { name: 'Meals', level: 2 })).toBeVisible();
    await dashboard.fullPlanLink.click();
    await expect(page).toHaveURL('/diet-planner/calendar');
  });

  test('"Log water" opens the hydration page', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.logWaterLink.click();
    await expect(page).toHaveURL('/diet-planner/hydration');
  });

  test('"Log a meal" opens the meal form sheet', async ({ page }) => {
    const dashboard = new DashboardPage(page);
    await dashboard.goto();

    await dashboard.logMealButton.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
