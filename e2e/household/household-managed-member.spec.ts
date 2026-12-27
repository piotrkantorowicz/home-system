import { addManagedChild, removeManagedMember } from '../diet-planner/utils/household-seed';

import { test, expect } from './fixtures';
import { HouseholdPage } from './pages/household.page';

test('owner renames a managed member', async ({ page }) => {
  const household = new HouseholdPage(page);
  await household.goto();

  const stamp = Date.now();
  const name = `Kid ${stamp}`;
  const newName = `Renamed ${stamp}`;
  const child = await addManagedChild(page, name);

  try {
    await household.goto();
    await household.renameMember(name, newName);

    await expect(household.memberRow(newName)).toBeVisible();
    await expect(household.memberRow(name)).toBeHidden();
  } finally {
    await removeManagedMember(page, child);
  }
});

test('owner prepares an own account for a managed member', async ({ page }) => {
  const household = new HouseholdPage(page);
  await household.goto();

  const stamp = Date.now();
  const name = `Kid ${stamp}`;
  const email = `kid-${stamp}@example.com`;
  const child = await addManagedChild(page, name);

  try {
    await household.goto();
    await household.giveOwnAccount(name, email);

    await expect(household.memberRow(name)).toContainText(`first sign-in with ${email}`);
    await page.reload();
    await expect(household.memberRow(name)).toContainText(`first sign-in with ${email}`);
  } finally {
    await removeManagedMember(page, child);
  }
});
