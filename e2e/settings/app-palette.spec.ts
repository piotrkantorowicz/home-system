import { test, expect } from './fixtures';
import { AppSettingsPage } from './pages/app-settings.page';

// The palette is a client preference (localStorage), applied as data-palette on <html> by the
// app and, before first paint, by the no-flash script in index.html — so it must survive a reload.
test.describe('App palette', () => {
  test('a chosen palette is applied and survives a reload', async ({ page }) => {
    const settings = new AppSettingsPage(page);
    await settings.goto();

    await settings.palette(/ocean teal/i).check();
    await expect.poll(() => settings.appliedPalette()).toBe('ocean');

    await page.reload();

    await expect(settings.palette(/ocean teal/i)).toBeChecked();
    await expect.poll(() => settings.appliedPalette()).toBe('ocean');
  });
});
