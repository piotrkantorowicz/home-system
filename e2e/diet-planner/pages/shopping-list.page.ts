import { BasePage } from './BasePage';

import type { Locator, Page } from '@playwright/test';

const CHECKS_URL = '**/api/v1/meals/shopping-list/checks';

export class ShoppingListPage extends BasePage {
  readonly heading: Locator;
  readonly offlineBanner: Locator;

  constructor(page: Page) {
    super(page);
    this.heading = page.getByRole('heading', { level: 1, name: /shopping list/i });
    this.offlineBanner = page.getByRole('status').filter({ hasText: /you are offline/i });
  }

  async goto() {
    await this.page.goto('/diet-planner/shopping-list');
    await this.heading.waitFor();
  }

  async reload() {
    await this.page.reload();
    await this.heading.waitFor();
  }

  row(productName: string) {
    return this.page.getByTestId('shopping-list-row').filter({ hasText: productName });
  }

  checkbox(productName: string) {
    return this.row(productName).getByRole('checkbox');
  }

  /** The mark on a tick that waits for the connection. */
  waitingMark(productName: string) {
    return this.row(productName).getByText(/waiting to sync/i);
  }

  /** The mark on a tick that could not be sent although the device is online. */
  savedLocallyMark(productName: string) {
    return this.row(productName).getByText(/saved on this device/i);
  }

  /**
   * click, not check(): ticking moves the row from "to buy" to "bought" (a new element), and
   * check() verifies the state on the element it clicked.
   */
  async toggle(productName: string) {
    await this.checkbox(productName).click();
  }

  goOffline() {
    return this.page.context().setOffline(true);
  }

  goOnline() {
    return this.page.context().setOffline(false);
  }

  /** The app can be loaded, but ticks do not reach the server. */
  async blockSaving() {
    await this.page.route(CHECKS_URL, (route) => route.abort('internetdisconnected'));
  }

  async allowSaving() {
    await this.page.unroute(CHECKS_URL);
  }

  /** The next attempt to send a tick, blocked or not. Call it before the action that sends it. */
  waitForSendAttempt() {
    return this.page.waitForRequest(
      (request) => request.url().endsWith('/shopping-list/checks') && request.method() === 'PUT',
    );
  }

  /** The server's answer to the next tick that is sent. Call it before the action that sends it. */
  waitForSavedTick() {
    return this.page.waitForResponse(
      (response) =>
        response.url().endsWith('/shopping-list/checks') && response.request().method() === 'PUT',
    );
  }
}
