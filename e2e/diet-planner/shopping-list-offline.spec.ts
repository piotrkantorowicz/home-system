import { deleteMeal, seedSharedShoppingListItem } from '../household/utils/seed';

import { expect, test } from './fixtures';
import { ShoppingListPage } from './pages';

test('a product ticked offline survives a reload and is sent when the connection returns', async ({
  page,
}) => {
  const list = new ShoppingListPage(page);
  await list.goto();
  const { productName, mealId } = await seedSharedShoppingListItem(page);

  try {
    await list.reload();
    await expect(list.checkbox(productName)).not.toBeChecked();

    // The connection drops in the shop: the tick stays on the device and says so.
    await list.goOffline();
    await expect(list.offlineBanner).toBeVisible();
    await list.toggle(productName);
    await expect(list.waitingMark(productName)).toBeVisible();
    await expect(list.checkbox(productName)).toBeChecked();

    // Without a connection the browser cannot load the app at all, so for the reload only the
    // saving of ticks is cut off.
    await list.blockSaving();
    // No retry is scheduled yet, so only the return of the connection can cause this attempt.
    const attempt = list.waitForSendAttempt();
    await list.goOnline();
    await attempt;
    await list.reload();
    await expect(list.savedLocallyMark(productName)).toBeVisible();
    await expect(list.checkbox(productName)).toBeChecked();

    // Offline again, and this time the connection really comes back: the tick is sent by itself.
    await list.goOffline();
    await expect(list.waitingMark(productName)).toBeVisible();
    await list.allowSaving();
    const saved = list.waitForSavedTick();
    await list.goOnline();
    expect((await saved).ok()).toBe(true);
    await expect(list.offlineBanner).toBeHidden();
    await expect(list.waitingMark(productName)).toHaveCount(0);
    await expect(list.savedLocallyMark(productName)).toHaveCount(0);

    // Nothing is kept on the device any more, so after a reload the tick comes from the server.
    await list.reload();
    await expect(list.checkbox(productName)).toBeChecked();
    await expect(list.savedLocallyMark(productName)).toHaveCount(0);
  } finally {
    await list.goOnline();
    await deleteMeal(page, mealId);
  }
});
