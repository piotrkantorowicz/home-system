import { test, expect } from './fixtures';
import { AppSettingsPage } from './pages/app-settings.page';

import type { Page } from '@playwright/test';

const PREFERENCES = '**/api/persons/me/preferences';

/** What the browser keeps of the settings. Removing it is the same as opening the app on a new device. */
async function forgetDevice(page: Page) {
  await page.evaluate(() => {
    for (const key of ['prefs', 'prefs-sync', 'theme', 'lang']) {
      localStorage.removeItem(`home-system-${key}`);
    }
  });
}

/** The app is done with the account: it took its settings and has nothing left to send. */
async function inStep(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = localStorage.getItem('home-system-prefs-sync');
        if (!raw) return false;
        const state = JSON.parse(raw) as { adopted: boolean; unsaved: string[] };
        return state.adopted && state.unsaved.length === 0;
      }),
    )
    .toBe(true);
}

const saved = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/persons/me/preferences') &&
      response.request().method() === 'PATCH' &&
      response.ok(),
  );

test.describe('Settings saved with the account', () => {
  test.use({ accountPreferences: 'real' });

  test('a palette chosen on one device is there on a new one', async ({ page }) => {
    const settings = new AppSettingsPage(page);
    /** Picking the palette that is already picked sends nothing, so there is nothing to wait for. */
    async function save(name: RegExp) {
      if (await settings.palette(name).isChecked()) return;
      const sent = saved(page);
      await settings.choosePalette(name);
      await sent;
    }
    await settings.goto();
    await inStep(page);
    // An earlier attempt that died half way may have left the account on either of the two.
    await save(/lime mint/i);

    try {
      await save(/ocean teal/i);
      await inStep(page);
      await forgetDevice(page);
      await page.reload();

      await expect.poll(() => settings.appliedPalette()).toBe('ocean');
      await expect(settings.palette(/ocean teal/i)).toBeChecked();
    } finally {
      // The worker's account is shared with every later spec of this worker.
      await save(/lime mint/i);
    }
  });
});

test.describe('A device with other settings than the account', () => {
  test('says what differs and saves the settings of the device on request', async ({ page }) => {
    const account: Record<string, unknown> = { palette: 'peach' };
    await page.route(PREFERENCES, async (route) => {
      const request = route.request();
      if (request.method() === 'PATCH') {
        const { fillOnly, ...sent } = request.postDataJSON() as Record<string, unknown>;
        if (!fillOnly) Object.assign(account, sent);
      }
      await route.fulfill({ json: account });
    });
    const settings = new AppSettingsPage(page);
    await settings.goto();
    // The first meeting is over once the account's palette shows.
    await expect.poll(() => settings.appliedPalette()).toBe('peach');
    await page.evaluate(() => {
      localStorage.removeItem('home-system-prefs-sync');
      localStorage.setItem('home-system-prefs', JSON.stringify({ palette: 'ocean' }));
    });
    await page.reload();

    const notice = page.getByRole('region', { name: /follow your account/i });
    await expect(notice).toBeVisible();
    await expect.poll(() => settings.appliedPalette()).toBe('peach');

    await notice.getByRole('button', { name: /use this device/i }).click();

    await expect(notice).toBeHidden();
    await expect.poll(() => settings.appliedPalette()).toBe('ocean');
    await expect.poll(() => account.palette).toBe('ocean');
  });
});
