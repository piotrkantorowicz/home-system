import { expect, type Page } from '@playwright/test';

/** The Budget overview for one month. */
export class BudgetOverviewPage {
  constructor(private readonly page: Page) {}

  async goto(month: string) {
    await this.page.goto(`/budget?month=${month}`);
    const setup = this.page.getByRole('button', { name: 'Set up Budget' });
    const overview = this.page.getByRole('heading', { name: 'Envelopes' });
    await expect(setup.or(overview)).toBeVisible();
    if (await setup.isVisible()) await setup.click();
    await expect(overview).toBeVisible();
  }

  copyButton() {
    return this.page.getByRole('button', { name: /copy last month's limits/i });
  }

  async setLimit(envelope: string, amount: string) {
    await this.page
      .getByRole('button', { name: new RegExp(`^(Set|Change) limit for ${envelope}$`) })
      .click();
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel(/^Limit/).fill(amount);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  }
}
