import { test, expect } from '../diet-planner/fixtures';

import { InvestmentsPage, WalletDetailPage } from './pages/investments.page';
import { archiveTrackedWallets, createWallet, listWallets, plnPattern, status } from './utils/seed';

// Wallets made here are archived afterwards; the deleted one is already gone.
test.describe('Investments corrections', () => {
  // Open the app first: the seed helpers read the access token from its localStorage.
  test.beforeEach(async ({ page }) => new InvestmentsPage(page).goto());
  test.afterEach(async ({ page }) => archiveTrackedWallets(page));

  test('correct a balance, a deposit and the wallet kind', async ({ page }) => {
    const name = `E2E fix ${Date.now().toString(36)}`;
    const id = await createWallet(page, name, { balance: '100.00' });
    await page.goto(`/investments/wallets/${id}`);
    const detail = new WalletDetailPage(page);

    await detail.editNewestBalance('150,25', 'corrected');
    await expect(detail.history).toContainText(plnPattern(15025));
    await expect(detail.history).toContainText('corrected');

    await detail.recordDeposit('80');
    await detail.editNewestDeposit('90');
    await expect(detail.contributions).toContainText(plnPattern(9000));
    await expect(detail.deleteButton).toBeHidden();

    await detail.correctKind('Cash');
    await expect(page.getByText(/^Cash · /)).toBeVisible();
  });

  test('delete a wallet that has nothing recorded', async ({ page }) => {
    const name = `E2E gone ${Date.now().toString(36)}`;
    const id = await createWallet(page, name);
    await page.goto(`/investments/wallets/${id}`);
    const detail = new WalletDetailPage(page);

    await detail.deleteWallet();

    const investments = new InvestmentsPage(page);
    await expect(investments.heading).toBeVisible();
    await expect(page.getByText('Wallet deleted.')).toBeVisible();
    await expect(investments.walletLink(name)).toBeHidden();
    expect(await status(page, `/api/investments/wallets/${id}`)).toBe(404);
    expect((await listWallets(page)).items.map((w) => w.id)).not.toContain(id);
  });
});
