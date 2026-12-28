import { BasePage } from '../../diet-planner/pages/BasePage';

import type { Locator, Page } from '@playwright/test';

/** `/investments` — net worth dashboard with the wallet list underneath. */
export class InvestmentsPage extends BasePage {
  readonly heading: Locator;
  readonly addWalletButton: Locator;
  readonly updateBalancesLink: Locator;
  readonly walletDialog: Locator;

  constructor(page: Page) {
    super(page);
    this.heading = page.getByRole('heading', { level: 1, name: 'Net worth' });
    this.addWalletButton = page.getByRole('button', { name: 'Add wallet' });
    this.updateBalancesLink = page.getByRole('link', { name: 'Update balances' });
    this.walletDialog = page.getByRole('dialog');
  }

  async goto() {
    await this.page.goto('/investments');
    await this.addWalletButton.waitFor();
  }

  /** The net-worth total (shared test id with `NetWorthSummary.test.tsx`). */
  total(): Locator {
    return this.page.getByTestId('net-worth-total');
  }

  /** Invested and gain under the total (shared test ids with `InvestmentsPage.test.tsx`). */
  invested(): Locator {
    return this.page.getByTestId('net-worth-invested');
  }

  gain(): Locator {
    return this.page.getByTestId('net-worth-gain');
  }

  /** The wallet's row in the list, found through its link. */
  walletRow(name: string): Locator {
    return this.page.getByRole('listitem').filter({ has: this.walletLink(name) });
  }

  walletLink(name: string): Locator {
    return this.page.getByRole('link', { name, exact: true });
  }

  /** Chooses Archive in the row's menu and confirms the question. */
  async archiveWallet(name: string) {
    await this.page.getByRole('button', { name: `Actions for ${name}` }).click();
    await this.page.getByRole('menuitem', { name: 'Archive' }).click();
    await this.page
      .getByRole('dialog', { name: `Archive ${name}?` })
      .getByRole('button', { name: 'Archive' })
      .click();
  }

  /** The "Archived · N" toggle under the active wallets. */
  archivedSummary(): Locator {
    return this.page.getByText(/^Archived · \d+$/);
  }

  restoreButton(name: string): Locator {
    return this.page.getByRole('button', { name: `Restore ${name}` });
  }

  /** Fills and submits the add-wallet dialog; resolves with the created wallet's id. */
  async addWallet(name: string, kind: string): Promise<string> {
    await this.addWalletButton.click();
    await this.walletDialog.getByLabel('Name', { exact: true }).fill(name);
    await this.walletDialog.getByLabel('Kind').selectOption({ label: kind });
    const created = this.page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/api/investments/wallets'),
    );
    await this.walletDialog.getByRole('button', { name: 'Save' }).click();
    const body = (await (await created).json()) as { id: string };
    await this.walletDialog.waitFor({ state: 'hidden' });
    return body.id;
  }
}

/** `/investments/wallets/:id`. */
export class WalletDetailPage extends BasePage {
  readonly amountInput: Locator;
  readonly saveBalanceButton: Locator;
  readonly history: Locator;
  readonly contributionAmountInput: Locator;
  readonly saveContributionButton: Locator;
  readonly contributions: Locator;
  readonly editButton: Locator;
  readonly deleteButton: Locator;
  readonly dialog: Locator;

  constructor(page: Page) {
    super(page);
    this.editButton = page.getByRole('button', { name: 'Edit', exact: true });
    this.deleteButton = page.getByRole('button', { name: 'Delete', exact: true });
    this.dialog = page.getByRole('dialog');
    this.amountInput = page.getByLabel(/^Balance \(/);
    this.saveBalanceButton = page.getByRole('button', { name: 'Save balance' });
    this.history = page.getByRole('table');
    this.contributionAmountInput = page.getByLabel(/^Amount \(/);
    this.saveContributionButton = page.getByRole('button', { name: 'Save', exact: true });
    this.contributions = page.getByRole('region', { name: 'Deposits and withdrawals' });
  }

  /** Records a deposit for today (the form's default date and direction). */
  async recordDeposit(amount: string) {
    await this.contributionAmountInput.fill(amount);
    const saved = this.page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/contributions'),
    );
    await this.saveContributionButton.click();
    await saved;
  }

  /** Edits the newest balance from the history and waits for the save. */
  async editNewestBalance(amount: string, note: string) {
    await this.history
      .getByRole('button', { name: /^Edit balance for/ })
      .first()
      .click();
    await this.dialog.getByLabel(/^Balance \(/).fill(amount);
    await this.dialog.getByLabel('Note (optional)').fill(note);
    await this.saveDialog('PUT', '/snapshots/');
  }

  /** Edits the newest deposit and waits for the save. */
  async editNewestDeposit(amount: string) {
    await this.contributions
      .getByRole('button', { name: /^Edit Deposit of/ })
      .first()
      .click();
    await this.dialog.getByLabel(/^Amount \(/).fill(amount);
    await this.saveDialog('PUT', '/contributions/');
  }

  /** Changes the wallet's kind in the edit form. */
  async correctKind(kind: string) {
    await this.editButton.click();
    await this.dialog.getByLabel('Kind').selectOption({ label: kind });
    await this.saveDialog('PUT', '/api/investments/wallets/');
  }

  /** Chooses Delete and confirms the question. */
  async deleteWallet() {
    await this.deleteButton.click();
    await this.dialog.getByRole('button', { name: 'Delete' }).click();
  }

  private async saveDialog(method: string, url: string) {
    const saved = this.page.waitForResponse(
      (r) => r.request().method() === method && r.url().includes(url),
    );
    await this.dialog.getByRole('button', { name: 'Save' }).click();
    await saved;
    await this.dialog.waitFor({ state: 'hidden' });
  }

  /** Records a balance for `date` (`YYYY-MM-DD`), or for today, the form's default. */
  async recordBalance(amount: string, date?: string) {
    if (date) await this.page.locator('#balance-date').fill(date);
    await this.amountInput.fill(amount);
    const saved = this.page.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().includes('/snapshots/'),
    );
    await this.saveBalanceButton.click();
    await saved;
  }
}

/** `/investments/check-in`. */
export class CheckInPage extends BasePage {
  readonly heading: Locator;

  constructor(page: Page) {
    super(page);
    this.heading = page.getByRole('heading', { level: 1, name: 'Monthly check-in' });
  }

  async goto() {
    await this.page.goto('/investments/check-in');
    await this.heading.waitFor();
  }

  balanceFor(walletName: string): Locator {
    return this.page.getByLabel(walletName, { exact: true });
  }

  /** The live "change since last balance" hint, e.g. `+199.50 PLN`. */
  changeHint(pattern: RegExp): Locator {
    return this.page.getByText(pattern);
  }

  saveButton(count: number): Locator {
    return this.page.getByRole('button', {
      name: `Save ${String(count)} balance${count === 1 ? '' : 's'}`,
    });
  }
}
