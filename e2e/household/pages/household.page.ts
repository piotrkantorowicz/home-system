import { BasePage } from '../../diet-planner/pages/BasePage';

import type { Locator, Page } from '@playwright/test';

export class HouseholdPage extends BasePage {
  readonly heading: Locator;
  readonly addMemberButton: Locator;
  readonly myInvitationsHeading: Locator;
  readonly leaveButton: Locator;
  readonly confirmButton: Locator;
  readonly cancelButton: Locator;
  readonly deleteButton: Locator;
  readonly settingsHeading: Locator;
  /** Per-member role selects — rendered for owners only; members see plain badges. */
  readonly roleSelects: Locator;

  constructor(page: Page) {
    super(page);
    this.heading = page.getByRole('heading', { level: 1 });
    this.addMemberButton = page.getByRole('button', { name: /add person/i });
    this.myInvitationsHeading = page.getByRole('heading', {
      name: /invitations for you/i,
    });
    this.leaveButton = page.getByRole('button', { name: /leave household/i });
    this.confirmButton = page.getByRole('button', { name: /^confirm$/i });
    this.cancelButton = page.getByRole('button', { name: /^cancel$/i });
    this.deleteButton = page.getByRole('button', { name: /delete household/i });
    this.settingsHeading = page.getByRole('heading', { name: 'Household name', exact: true });
    this.roleSelects = page.getByRole('combobox', { name: /^role for /i });
  }

  /** The subtitle under the title: "<household name> · N people share …". */
  summary(householdName: string): Locator {
    const escaped = householdName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.getByText(new RegExp(`^${escaped} · \\d+ (person|people) share`));
  }

  memberRow(name: string): Locator {
    return this.page.getByRole('listitem').filter({ hasText: name });
  }

  roleSelectFor(name: string): Locator {
    return this.page.getByRole('combobox', { name: `Role for ${name}` });
  }

  /** Changes a role and answers the question the page asks first, when it asks one. */
  async changeRole(name: string, role: 'Owner' | 'Adult' | 'Child' | 'Guest') {
    const select = this.roleSelectFor(name);
    const current = await select.inputValue();
    if (current === role) return;
    // Only a change between Child and Guest applies at once.
    const minor = ['Child', 'Guest'];
    const asks = !(minor.includes(current) && minor.includes(role));
    const saved = this.page.waitForResponse(
      (response) =>
        response.url().endsWith('/role') && response.request().method() === 'PUT' && response.ok(),
    );
    await select.selectOption(role);
    if (asks) await this.confirmButton.click();
    await saved;
  }

  async goto() {
    await this.page.goto('/household');
    await this.heading.waitFor();
  }

  async inviteByEmail(email: string, role: 'Adult' | 'Child' | 'Guest' = 'Adult') {
    await this.addMemberButton.click();
    await this.page.getByRole('tab', { name: /by email/i }).click();
    await this.page.getByLabel(/email address/i).fill(email);
    await this.page.getByLabel(/^role$/i).selectOption(role);
    await this.page.getByRole('button', { name: /invite by email/i }).click();
    // The dialog closes on success — a real state change, unlike the transient toast.
    await this.page.getByRole('dialog').waitFor({ state: 'hidden' });
  }

  /** The pending-invitation row shown on the invitee's own "Invitations for you" panel. */
  invitationFrom(householdName: string): Locator {
    return this.page.getByRole('listitem').filter({ hasText: householdName });
  }

  async acceptInvitationFrom(householdName: string) {
    await this.myInvitationsHeading.waitFor();
    await this.invitationFrom(householdName)
      .getByRole('button', { name: /^accept$/i })
      .click();
    // Wait for the real effect (membership now shows in place of the invitations
    // panel) rather than the transient join toast, which is prone to disappearing
    // before a slower poll notices it.
    await this.summary(householdName).waitFor();
  }

  async declineInvitationFrom(householdName: string) {
    await this.myInvitationsHeading.waitFor();
    const row = this.invitationFrom(householdName);
    await row.getByRole('button', { name: /^decline$/i }).click();
    // The row disappears on the real effect, rather than waiting on the toast.
    await row.waitFor({ state: 'hidden' });
  }

  async renameMember(name: string, newName: string) {
    await this.page.getByRole('button', { name: `Actions for ${name}` }).click();
    await this.page.getByRole('menuitem', { name: `Rename ${name}` }).click();
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel(/display name/i).fill(newName);
    await dialog.getByRole('button', { name: /^save$/i }).click();
    await dialog.waitFor({ state: 'hidden' });
  }

  async giveOwnAccount(name: string, email: string) {
    const dialog = await this.submitOwnAccount(name, email);
    await dialog.waitFor({ state: 'hidden' });
  }

  /** Sends the address and returns the dialog, which stays open when the address is refused. */
  async submitOwnAccount(name: string, email: string): Promise<Locator> {
    await this.page.getByRole('button', { name: `Actions for ${name}` }).click();
    await this.page.getByRole('menuitem', { name: `Give their own account: ${name}` }).click();
    const dialog = this.page.getByRole('dialog');
    await dialog.getByLabel(/email address/i).fill(email);
    await dialog.getByRole('button', { name: /^save$/i }).click();
    return dialog;
  }

  async leaveHousehold() {
    await this.leaveButton.click();
    await this.confirmButton.click();
  }
}
