import { test, expect } from './fixtures';
import { AppSettingsPage } from './pages/app-settings.page';

// The palette is kept in localStorage and saved with the account (here a stub, see the auth
// fixture). The app applies it as data-palette on <html> and, before first paint, so does the
// no-flash script in index.html: it must survive a reload.
test.describe('App palette', () => {
  test('a chosen palette is applied and survives a reload', async ({ page }) => {
    const settings = new AppSettingsPage(page);
    await settings.goto();

    await settings.choosePalette(/ocean teal/i);
    await expect.poll(() => settings.appliedPalette()).toBe('ocean');

    await page.reload();

    await expect(settings.palette(/ocean teal/i)).toBeChecked();
    await expect.poll(() => settings.appliedPalette()).toBe('ocean');
  });
});
