import { test, expect } from '../diet-planner/fixtures';

import { BudgetOverviewPage } from './pages/budget-overview.page';
import { clearLimits } from './utils/seed';

// Months no other spec writes to, so the copy sees only this test's limits.
const PREVIOUS = '2031-03';
const MONTH = '2031-04';

test.describe('Budget limit copy', () => {
  // Also before the test: a limit left in either month would hide the offer.
  test.beforeEach(async ({ page }) => {
    await page.goto('/budget');
    await clearLimits(page, PREVIOUS);
    await clearLimits(page, MONTH);
  });
  test.afterEach(async ({ page }) => {
    await clearLimits(page, PREVIOUS);
    await clearLimits(page, MONTH);
  });

  test("copies last month's limits in one action", async ({ page }) => {
    const budget = new BudgetOverviewPage(page);
    await budget.goto(PREVIOUS);
    await budget.setLimit('Everyday', '250');

    await budget.goto(MONTH);
    await budget.copyButton().click();

    await expect(page.getByText(/of 250\.00$/).first()).toBeVisible();
    await expect(budget.copyButton()).toBeHidden();
  });
});
