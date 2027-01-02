import { test, expect } from '../diet-planner/fixtures';

import {
  archiveCategories,
  archiveTrackedEnvelopes,
  createEnvelope,
  ensureBudget,
} from './utils/seed';

// A category cannot be deleted, so the one that the test adds is archived.
test.describe('Budget categories', () => {
  let stamp: string;
  test.afterEach(async ({ page }) => {
    await archiveTrackedEnvelopes(page);
    await archiveCategories(page, stamp);
  });

  test('owner adds a category, records an expense in it, renames and archives it', async ({
    page,
  }) => {
    stamp = Date.now().toString(36);
    const name = `E2E ${stamp}`;
    const renamed = `Renamed ${stamp}`;
    const envelope = `Categories ${stamp}`;

    await page.goto('/budget');
    await ensureBudget(page);
    await createEnvelope(page, envelope, 'Household');
    await page.goto('/budget/categories');

    await page.getByRole('button', { name: 'New category' }).click();
    const form = page.getByRole('dialog');
    await expect(form.getByText('Everybody who uses this budget sees the name.')).toBeVisible();
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByTitle('Paw').click();
    await form.getByTitle('Teal').click();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toBeHidden();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    // It can be used at once.
    await page.goto('/budget/expenses?add=1');
    const expense = page.getByRole('dialog');
    await expense.getByLabel(/^Amount/).fill('12.34');
    await expense.getByText(name, { exact: true }).click();
    await expense.getByLabel('Envelope').selectOption({ label: `${envelope} · shared` });
    await expense.getByText('Household account', { exact: true }).click();
    await expense.getByRole('button', { name: /^Save( [\d.]+)?$/ }).click();
    await expect(expense).toBeHidden();
    await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();

    // A new name shows on what is already recorded.
    await page.goto('/budget/categories');
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await form.getByLabel('Name', { exact: true }).fill(renamed);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form).toBeHidden();
    await page.goto('/budget/expenses');
    await expect(page.getByRole('link', { name: new RegExp(renamed) })).toBeVisible();

    // Archived, it stays on the expense and is no longer offered for a new one.
    await page.goto('/budget/categories');
    await page.getByRole('button', { name: `Actions for ${renamed}` }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await expect(page.getByRole('button', { name: `Actions for ${renamed}` })).toHaveCount(0);
    await page.goto('/budget/expenses');
    await expect(page.getByRole('link', { name: new RegExp(renamed) })).toBeVisible();
    await page.getByRole('button', { name: 'Add expense' }).click();
    await expect(expense.getByText('Groceries', { exact: true })).toBeVisible();
    await expect(expense.getByText(renamed, { exact: true })).toHaveCount(0);
  });
});
