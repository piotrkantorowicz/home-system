import { test, expect } from '../diet-planner/fixtures';

import { ensureBudget, voidIncomes } from './utils/seed';

// An income cannot be deleted, so the one that the test adds is voided.
test.describe('Budget income', () => {
  let stamp: string;
  test.afterEach(async ({ page }) => {
    await voidIncomes(page, stamp);
  });

  test('owner adds a private income, sees it on the overview, corrects and voids it', async ({
    page,
  }) => {
    stamp = Date.now().toString(36);
    const source = `Salary ${stamp}`;
    await page.goto('/budget');
    await ensureBudget(page);
    await page.goto('/budget/income');

    await page.getByRole('button', { name: 'Add income' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Who can see it')).toHaveValue('Personal');
    await dialog.getByLabel('Amount (PLN)').fill('1234.50');
    await dialog.getByLabel('Where it came from').fill(source);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    // The list moves to the private incomes, where the new one is.
    await expect(page).toHaveURL(/scope=personal/);
    const row = page.getByRole('listitem').filter({ hasText: source });
    await expect(row.getByText('Private', { exact: true })).toBeVisible();

    await page.goto('/budget?scope=personal');
    await expect(page.getByText('Income minus spending')).toBeVisible();
    await page.getByRole('link', { name: 'All income' }).click();
    await expect(page).toHaveURL(/\/budget\/income\?.*scope=personal/);

    await row.getByRole('button', { name: /^Actions for/ }).click();
    await page.getByRole('menuitem', { name: 'Correct' }).click();
    await dialog.getByLabel('Amount (PLN)').fill('1300');
    await dialog.getByLabel('Reason').fill('Typo');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText(/1\D?300\.00/);

    await row.getByRole('button', { name: /^Actions for/ }).click();
    await page.getByRole('menuitem', { name: 'Void income' }).click();
    await dialog.getByLabel('Reason').fill('Entered twice');
    await dialog.getByRole('button', { name: 'Void income' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(0);
    await page.getByLabel('Show voided income').check();
    await expect(row.getByText('Voided', { exact: true })).toBeVisible();
  });
});
