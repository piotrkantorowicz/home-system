import { test, expect } from '../diet-planner/fixtures';

import { InvestmentsPage, WalletDetailPage } from './pages/investments.page';
import { archiveTrackedWallets, createWallet } from './utils/seed';

test.describe('Investments archive', () => {
  test.afterEach(async ({ page }) => archiveTrackedWallets(page));

  test('archiving asks first, explains what can still change, and restores in one click', async ({
    page,
  }) => {
    const name = `E2E archive ${Date.now().toString(36)}`;
    // Open the app first — the seed helpers read the access token from its localStorage.
    const investments = new InvestmentsPage(page);
    await investments.goto();
    await createWallet(page, name, { balance: '100' });
    await page.reload();

    await investments.archiveWallet(name);
    await expect(investments.archivedSummary()).toBeFocused();
    await investments.archivedSummary().click();
    await investments.walletLink(name).click();

    const detail = new WalletDetailPage(page);
    await expect(page.getByText(/This wallet is archived: it doesn't count/)).toBeVisible();
    await expect(page.getByText(/This date has a balance/)).toBeVisible();
    await expect(detail.saveBalanceButton).toBeEnabled();

    await investments.goto();
    await investments.archivedSummary().click();
    await investments.restoreButton(name).click();
    await expect(investments.restoreButton(name)).toBeHidden();
    await expect(page.getByRole('button', { name: `Actions for ${name}` })).toBeVisible();
  });
});
