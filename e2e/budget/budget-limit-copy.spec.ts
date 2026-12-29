import { test, expect } from '../diet-planner/fixtures';

import { BudgetOverviewPage } from './pages/budget-overview.page';
import { archiveTrackedEnvelopes, clearLimits, createEnvelope } from './utils/seed';

// Months no other spec writes to, so the copy sees only this test's limits.
const PREVIOUS = '2031-03';
const MONTH = '2031-04';

test.describe('Budget limit copy', () => {
  // Also before the test: a limit left in either month would change what is offered and copied.
  test.beforeEach(async ({ page }) => {
    await page.goto('/budget');
    await clearLimits(page, PREVIOUS);
    await clearLimits(page, MONTH);
  });
  test.afterEach(async ({ page }) => {
    await clearLimits(page, PREVIOUS);
    await clearLimits(page, MONTH);
    await archiveTrackedEnvelopes(page);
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

  test('fills in only the missing limits of a partly filled month', async ({ page }) => {
    const budget = new BudgetOverviewPage(page);
    await budget.goto(PREVIOUS);
    const name = `Partly ${Date.now().toString(36)}`;
    await createEnvelope(page, name, 'Household');
    await budget.goto(PREVIOUS);
    await budget.setLimit('Everyday', '250');
    await budget.setLimit(name, '90');

    await budget.goto(MONTH);
    await budget.setLimit('Everyday', '300');
    await budget.copyButton().click();

    await expect(page.getByText(/of 90\.00$/).first()).toBeVisible();
    await expect(page.getByText(/of 300\.00$/).first()).toBeVisible();
    await expect(page.getByText(/of 250\.00$/)).toHaveCount(0);
    await expect(budget.copyButton()).toBeHidden();
  });

  test('keeps a hidden offer away after a reload', async ({ page }) => {
    const budget = new BudgetOverviewPage(page);
    await budget.goto(PREVIOUS);
    await budget.setLimit('Everyday', '250');

    await budget.goto(MONTH);
    await budget.hideCopyOfferButton().click();
    await expect(budget.copyButton()).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Envelopes', exact: true })).toBeFocused();

    // The month before is what the offer depends on: without waiting for it, "hidden" proves nothing.
    const previous = page.waitForResponse(
      (r) => r.url().includes('/api/budget/summary') && r.url().includes(PREVIOUS) && r.ok(),
    );
    await page.reload();
    await previous;
    await expect(page.getByRole('heading', { name: 'Envelopes', exact: true })).toBeVisible();
    await expect(budget.copyButton()).toBeHidden();
  });
});
