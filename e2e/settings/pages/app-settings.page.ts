import { expect } from '../fixtures';

import type { Page } from '@playwright/test';

/** App & account (`/settings/app`): theme, palette, language, units, account. */
export class AppSettingsPage {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async goto() {
    await this.page.goto('/settings/app');
    await expect(
      this.page.getByRole('heading', { name: /app & account/i, level: 1 }),
    ).toBeVisible();
  }

  palette(name: RegExp) {
    return this.page.getByRole('group', { name: /colour palette/i }).getByRole('radio', { name });
  }

  /** The radio is visually hidden and its swatch covers it, so click the visible label text. */
  async choosePalette(name: RegExp) {
    await this.page.getByRole('group', { name: /colour palette/i }).getByText(name).click();
    await expect(this.palette(name)).toBeChecked();
  }

  /** The palette applied to the document (`data-palette` on <html>); poll it with `expect.poll`. */
  appliedPalette() {
    return this.page.evaluate(() => document.documentElement.dataset.palette);
  }
}
