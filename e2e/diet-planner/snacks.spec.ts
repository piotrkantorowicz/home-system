import { format, subDays } from 'date-fns';

import { test, expect } from './fixtures';
import { CalendarPage, DashboardPage } from './pages';
import { clearMealsInSlot, seedMealSchedule, seedProducts } from './utils/seed';

test.describe('Snacks', () => {
  test('a snack is added, changed and deleted in the day view', async ({ page }) => {
    // A day that no other test plans.
    const date = format(subDays(new Date(), 60), 'yyyy-MM-dd');
    const product = `E2E Snack ${String(Date.now())}`;
    const calendar = new CalendarPage(page);
    await calendar.open();
    await seedMealSchedule(page);
    await seedProducts(page, [product]);
    await clearMealsInSlot(page, date);
    await page.goto(`/diet-planner/calendar?view=day&date=${date}`);
    try {
      // The seeded product has 100 kcal in 100 g.
      await calendar.addSnack(product, 150, 'Snack');
      await expect(calendar.dayEaten).toHaveText('150');
      await expect(page.getByLabel('Done', { exact: true })).toHaveCount(1);

      await calendar.changeSnackAmount(product, 200);
      await expect(calendar.dayEaten).toHaveText('200');
      await page.reload();
      await expect(calendar.dayEaten).toHaveText('200');

      await calendar.deleteSnack(product);
      await expect(calendar.snackMenu(product)).toHaveCount(0);
      await expect(calendar.dayEaten).toHaveText('0');
    } finally {
      await clearMealsInSlot(page, date);
    }
  });

  test('a snack is added from Today', async ({ page }) => {
    const product = `E2E Today Snack ${String(Date.now())}`;
    const dashboard = new DashboardPage(page);
    // The dialog and the row of a snack are the same on both screens.
    const calendar = new CalendarPage(page);
    await dashboard.goto();
    await seedMealSchedule(page);
    await seedProducts(page, [product]);
    await page.reload();

    try {
      await calendar.addSnack(product, 100, 'Snack');
      await expect(calendar.snackMenu(product)).toBeVisible();
      await calendar.deleteSnack(product);
      await expect(calendar.snackMenu(product)).toHaveCount(0);
    } finally {
      await clearMealsInSlot(page, format(new Date(), 'yyyy-MM-dd'), 'Snack');
    }
  });
});
