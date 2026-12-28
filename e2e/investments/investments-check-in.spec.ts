import { test, expect } from '../diet-planner/fixtures';

import { CheckInPage, InvestmentsPage, WalletDetailPage } from './pages/investments.page';
import {
  archiveTrackedWallets,
  createWallet,
  minor,
  netWorth,
  netWorthHistory,
  plnPattern,
  trackWallet,
} from './utils/seed';

const todayInWarsaw = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw' }).format(new Date());

// Each worker owns its own household; wallets made here are archived afterwards so the
// household's total only moves by what this test records.
test.describe('Investments check-in', () => {
  test.afterEach(async ({ page }) => archiveTrackedWallets(page));

  test('create a wallet, record a balance, check in two wallets, and the dashboard reflects them', async ({
    page,
  }) => {
    const stamp = Date.now().toString(36);
    const ike = `E2E IKE ${stamp}`;
    const savings = `E2E savings ${stamp}`;
    // Open the app first — the seed helpers read the access token from its localStorage.
    const investments = new InvestmentsPage(page);
    await investments.goto();
    const before = minor((await netWorth(page)).total);

    // A wallet created in the UI, with a first balance recorded on its page.
    trackWallet(page, await investments.addWallet(ike, 'IKE'));
    await investments.walletLink(ike).click();
    const detail = new WalletDetailPage(page);
    await detail.recordBalance('900', '2026-01-31');
    // The form empties itself once the save has settled; typing before that would be wiped.
    await expect(detail.amountInput).toHaveValue('');
    await detail.recordBalance('1000,50', todayInWarsaw());
    await expect(detail.history).toContainText(plnPattern(100050));

    // A second wallet, then one check-in for both — the same date replaces today's balance.
    await createWallet(page, savings);
    const checkIn = new CheckInPage(page);
    await checkIn.goto();
    await checkIn.balanceFor(ike).fill('1200');
    await checkIn.balanceFor(savings).fill('300,25');
    // The balance being replaced is named, and the change is against the one before the date.
    await expect(page.getByText(/This replaces 1.?000[.,]50\sPLN/)).toBeVisible();
    await expect(checkIn.changeHint(/\+300[.,]00\sPLN/)).toBeVisible();
    await checkIn.saveButton(2).click();

    // Back on the dashboard: the total moved by exactly what was recorded, and so did history.
    await expect(page).toHaveURL('/investments');
    const expected = before + 120000 + 30025;
    await expect(investments.total()).toHaveText(plnPattern(expected));
    expect(minor((await netWorth(page)).total)).toBe(expected);
    const points = (await netWorthHistory(page)).points;
    expect(minor(points.at(-1)?.total ?? '0')).toBe(expected);
  });
});
