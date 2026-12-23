import { expect, test } from '@playwright/test';

import { LogoutPage } from '../diet-planner/pages/logout.page';
import { credentialsFor } from '../shared/auth-paths';
import { loginViaAuthentik, submitAuthentikCredentials } from '../shared/authentik-login';

import type { Browser, Page } from '@playwright/test';

const API = 'http://localhost:5050/api/**';
const TOKEN = 'http://localhost:9000/application/o/token/';
const CORS = {
  'access-control-allow-origin': 'http://localhost:5173',
  'access-control-allow-credentials': 'true',
};

/**
 * A login of its own: signing out or breaking the session here must not touch the tokens the
 * other specs reuse.
 */
async function freshContext(browser: Browser) {
  return browser.newContext({ storageState: { cookies: [], origins: [] } });
}

/** The API rejects the token and Authentik refuses to renew it. */
async function loseSession(page: Page) {
  await page.route(TOKEN, (route) =>
    route.fulfill({ status: 400, headers: CORS, json: { error: 'invalid_grant' } }),
  );
  await page.route(API, (route) => route.fulfill({ status: 401, headers: CORS }));
}

/** Signs in from the session dialog; `credentials` when Authentik will ask for them. */
async function signInThroughPopup(
  page: Page,
  credentials: { username: string; password: string } | null,
) {
  const popupPromise = page.waitForEvent('popup');
  await page
    .getByRole('dialog', { name: /your session has ended/i })
    .getByRole('button', { name: /sign in/i })
    .click();
  const popup = await popupPromise;
  const closed = popup.waitForEvent('close', { timeout: 30_000 });
  if (credentials) {
    await submitAuthentikCredentials(popup, credentials.username, credentials.password);
  }
  // Authentik may ask for consent first (it did with a live session); else the popup just ends.
  const consent = popup.getByText(/about to sign into/i);
  const asked = await Promise.race([
    closed.then(() => false),
    consent.waitFor({ timeout: 30_000 }).then(
      () => true,
      () => false,
    ),
  ]);
  if (asked) await popup.getByRole('button', { name: /^continue$/i }).click();
  await closed;
}

test.describe('Lost session', () => {
  for (const authentikSession of [true, false]) {
    test(`popup sign-in keeps the typed form, ${authentikSession ? 'with' : 'without'} an Authentik session`, async ({
      browser,
    }, testInfo) => {
      const { username, password } = credentialsFor(testInfo.parallelIndex);
      const context = await freshContext(browser);
      try {
        const page = await context.newPage();
        await loginViaAuthentik(page, username, password);
        await page.goto('/diet-planner/products/new');

        const name = `E2E Session Product ${String(Date.now())}`;
        // includeHidden: the open dialog hides the page behind it from role queries.
        const nameInput = page.getByRole('textbox', { name: /product name/i, includeHidden: true });
        await nameInput.fill(name);
        for (const field of [/calories/i, /protein/i, /carbs/i, /^fat/i]) {
          await page.getByRole('spinbutton', { name: field }).fill('10');
        }
        const save = page.getByRole('button', { name: /save|create/i });

        await loseSession(page);
        await save.click();
        const dialog = page.getByRole('dialog', { name: /your session has ended/i });
        await expect(dialog).toBeVisible();
        await expect(nameInput).toHaveValue(name);

        await page.unroute(API);
        await page.unroute(TOKEN);
        // Authentik's own cookie decides whether the popup asks for the password again.
        if (!authentikSession) await context.clearCookies();

        if (!authentikSession) {
          // Closing the popup is reported, and the button works again.
          const abandoned = page.waitForEvent('popup');
          await dialog.getByRole('button', { name: /sign in/i }).click();
          await (await abandoned).close();
          await expect(dialog.getByRole('alert')).toBeVisible();
        }
        await signInThroughPopup(page, authentikSession ? null : { username, password });

        await expect(dialog).toBeHidden();
        await expect(page).toHaveURL(/\/diet-planner\/products\/new$/);
        await expect(nameInput).toHaveValue(name);

        const created = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === '/api/v1/products',
        );
        await save.click();
        expect((await created).status()).toBe(201);
      } finally {
        await context.close();
      }
    });
  }

  test('a refused background renewal keeps the form and offers sign-in', async ({
    browser,
  }, testInfo) => {
    const { username, password } = credentialsFor(testInfo.parallelIndex);
    const context = await freshContext(browser);
    try {
      const page = await context.newPage();
      await loginViaAuthentik(page, username, password);
      await page.goto('/diet-planner/products/new');
      const name = `E2E Renewal Product ${String(Date.now())}`;
      const nameInput = page.getByRole('textbox', { name: /product name/i, includeHidden: true });
      await nameInput.fill(name);

      await page.route(TOKEN, (route) =>
        route.fulfill({ status: 400, headers: CORS, json: { error: 'invalid_grant' } }),
      );
      // The app renews 120 s before expiry. Shorten the stored token and have the app re-read
      // it, as it does when another tab writes it, so the renewal runs within seconds.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith('oidc.user:')) ?? '';
        const user = JSON.parse(localStorage.getItem(key) ?? '{}') as { expires_at: number };
        user.expires_at = Math.floor(Date.now() / 1000) + 123;
        localStorage.setItem(key, JSON.stringify(user));
        window.dispatchEvent(new StorageEvent('storage', { key }));
      });

      // No API call is made: the failed renewal alone raises the dialog.
      const dialog = page.getByRole('dialog', { name: /your session has ended/i });
      await expect(dialog).toBeVisible({ timeout: 20_000 });
      await expect(nameInput).toHaveValue(name);
      await expect(page.getByText('Authentication Error')).toBeHidden();

      await page.unroute(TOKEN);
      await signInThroughPopup(page, null);
      await expect(dialog).toBeHidden();
      await expect(nameInput).toHaveValue(name);
    } finally {
      await context.close();
    }
  });

  test('signing out in one tab signs the other tab out', async ({ browser }, testInfo) => {
    const { username, password } = credentialsFor(testInfo.parallelIndex);
    const context = await freshContext(browser);
    try {
      const first = await context.newPage();
      await loginViaAuthentik(first, username, password);
      const second = await context.newPage();
      await second.goto('/');
      await expect(second.getByRole('button', { name: /user menu/i })).toBeVisible();

      const logoutPage = new LogoutPage(first);
      await logoutPage.logout();

      await expect(second.getByRole('heading', { name: /you are signed out/i })).toBeVisible();
      await expect(second.getByRole('button', { name: /user menu/i })).toBeHidden();
    } finally {
      await context.close();
    }
  });
});
