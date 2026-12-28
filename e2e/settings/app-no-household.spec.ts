import { test, expect } from './fixtures';
import { AppSettingsPage } from './pages/app-settings.page';

// The household lookup is answered in the browser: taking the worker's user out of its household
// would break the specs that share it.
test.describe('Settings before a household exists', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/households/me', (route) => route.fulfill({ status: 404 }));
  });

  test('setup leads to Settings, which offers no diet settings', async ({ page }) => {
    await page.goto('/household');
    await page.getByRole('link', { name: /language and appearance/i }).click();

    await expect(page).toHaveURL('/settings/app');
    const settings = new AppSettingsPage(page);
    await expect(settings.palette(/ocean teal/i)).toBeVisible();
    await expect(page.getByRole('link', { name: /diet settings/i })).toHaveCount(0);
  });
});
