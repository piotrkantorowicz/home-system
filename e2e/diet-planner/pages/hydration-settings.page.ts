import { BasePage } from './BasePage';
import { gotoProfileSection } from './profile-hub.helper';

import type { Page, Locator } from '@playwright/test';

export class HydrationSettingsPage extends BasePage {
  readonly dailyTargetInput: Locator;
  readonly glassSizeInput: Locator;
  readonly saveSettingsButton: Locator;
  readonly savedToast: Locator;

  constructor(page: Page) {
    super(page);
    this.dailyTargetInput = page.getByLabel(/daily water target/i);
    this.glassSizeInput = page.getByLabel(/glass size/i);
    this.saveSettingsButton = page.getByRole('button', { name: /save settings/i });
    this.savedToast = page.getByText(/settings saved successfully/i);
  }

  async goto() {
    await gotoProfileSection(this.page, 'hydration');
  }

  async updateSettings(data: { dailyTargetMl?: number; glassSizeMl?: number }) {
    if (data.dailyTargetMl !== undefined) {
      await this.dailyTargetInput.fill(String(data.dailyTargetMl));
    }
    if (data.glassSizeMl !== undefined) {
      await this.glassSizeInput.fill(String(data.glassSizeMl));
    }
    await this.saveSettingsButton.click();
  }
}
