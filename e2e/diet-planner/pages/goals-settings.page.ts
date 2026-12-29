import { BasePage } from './BasePage';
import { gotoProfileSection } from './profile-hub.helper';

import type { Page, Locator } from '@playwright/test';

export class GoalsSettingsPage extends BasePage {
  readonly startDateInput: Locator;
  readonly saveButton: Locator;
  readonly savedToast: Locator;

  constructor(page: Page) {
    super(page);
    this.startDateInput = page.getByRole('textbox', { name: /plan start date/i });
    this.saveButton = page.getByRole('button', { name: /save goals/i });
    this.savedToast = page.getByText(/goals saved successfully/i);
  }

  async goto() {
    await gotoProfileSection(this.page, 'goals');
  }

  async saveStartDate(date: string) {
    await this.startDateInput.fill(date);
    await this.saveButton.click();
  }
}
