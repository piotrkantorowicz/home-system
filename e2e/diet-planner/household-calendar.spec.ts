import { test, expect } from './fixtures';
import { CalendarPage } from './pages';
import { addManagedChild, removeManagedMember, seedRecipe } from './utils/household-seed';
import { seedMealSchedule } from './utils/seed';

import type { ManagedMember } from './utils/household-seed';

test.describe.configure({ mode: 'serial' });

test.describe('Household calendar', () => {
  const stamp = Date.now();
  const childName = `E2E Kid ${stamp}`;
  const slotName = `Kid breakfast ${stamp}`;
  const recipeName = `E2E Kid Porridge ${stamp}`;
  let child: ManagedMember | undefined;

  // `page` is test-scoped, so clean up after the test rather than in afterAll.
  test.afterEach(async ({ page }) => {
    if (child) await removeManagedMember(page, child);
    child = undefined;
  });

  test('an adult sets meal times for a managed child and plans a meal for them', async ({
    page,
  }) => {
    const calendar = new CalendarPage(page);
    await calendar.open();
    // The caller needs their own grid for the last step; the child starts without meal times.
    await seedMealSchedule(page);
    child = await addManagedChild(page, childName);
    await seedRecipe(page, recipeName, 'Private');

    // The filter opens on the caller; switch to the child.
    await page.reload();
    await calendar.weekGrid.waitFor();
    await calendar.personFilter.selectOption({ label: childName });
    await expect(page).toHaveURL(new RegExp(`person=${child.personId}`));

    // No meal times yet: set the child's through the dialog, which starts empty.
    await expect(page.getByText(`${childName} has no meal times yet.`)).toBeVisible();
    await page.getByRole('button', { name: 'Set up meal schedule', exact: true }).click();
    const times = page.getByRole('dialog', { name: `Meal times for ${childName}` });
    await expect(times.getByLabel('Slot Name')).toHaveValue('');
    await times.getByLabel('Slot Name').fill(slotName);
    await times.getByLabel('Default Time').fill('07:30');
    await times.getByRole('button', { name: 'Save Schedule' }).click();
    await expect(times).toBeHidden();

    // The grid now shows the child's own schedule; plan from the form.
    await calendar.clickAddMeal('Mon', slotName);
    await expect(calendar.assignToPicker).toHaveValue(child.personId);
    await calendar.fillMealForm(recipeName);
    // The recipe is the caller's private one, so the form offers to share it first.
    await calendar.sharePrivateRecipe();
    await calendar.submitMealForm();
    await calendar.expectMealInDay('Mon', recipeName);

    // The selection survives a reload.
    await page.reload();
    await calendar.weekGrid.waitFor();
    await expect(calendar.personFilter).toHaveValue(child.personId);
    await calendar.expectMealInDay('Mon', recipeName);

    // Back on the caller's own plan (always listed first) the child's meal is gone.
    await calendar.personFilter.selectOption({ index: 0 });
    await expect(page).not.toHaveURL(/person=/);
    // The address changes first: the child's grid has to go before the caller's one counts.
    await expect(page.getByRole('rowheader', { name: slotName })).toHaveCount(0);
    await calendar.weekGrid.waitFor();
    await expect(calendar.mealChips(recipeName)).toHaveCount(0);
  });
});
