import { expect } from '@playwright/test';

import { BasePage } from './BasePage';

import type { Page, Locator } from '@playwright/test';

/**
 * The calendar week view was rebuilt as WeekGrid for the #208 redesign: a
 * single ARIA grid (role="grid" / "columnheader" / "rowheader" / "gridcell"),
 * empty day/slot cells hold a dashed "Add Meal" button, and a scheduled meal
 * is a "chip" <button> that opens a dropdown menu (Edit / Delete / Mark done /
 * …) — it is no longer a link. See docs/e2e/meals.md.
 */
export class CalendarPage extends BasePage {
  /** The week grid — WeekGrid renders a skeleton until the meals query resolves. */
  readonly weekGrid: Locator;
  readonly mealFormDialog: Locator;
  readonly dayViewRadio: Locator;
  readonly weekViewRadio: Locator;
  readonly dayEaten: Locator;
  /** Household person filter — only rendered when the household has more than one member. */
  readonly personFilter: Locator;
  /** "Plan for" picker in the meal form — only when the caller may plan for someone else. */
  readonly assignToPicker: Locator;

  constructor(page: Page) {
    super(page);
    this.personFilter = page.getByRole('combobox', { name: /^person$/i });
    this.assignToPicker = page.getByRole('dialog').getByLabel(/plan for/i);
    this.weekGrid = page.getByRole('grid');
    this.mealFormDialog = page.getByRole('dialog');
    this.dayViewRadio = page.getByRole('radio', { name: /^day$/i });
    this.weekViewRadio = page.getByRole('radio', { name: /^week$/i });
    this.dayEaten = page.getByTestId('day-summary-calories');
  }

  async goto() {
    await this.open();
    await this.weekGrid.waitFor();
  }

  /** Without meal times there is no grid: use this when the caller may not have any yet. */
  async open() {
    await this.page.goto('/diet-planner/calendar');
    await this.page.getByRole('heading', { name: 'Meal plan', exact: true }).waitFor();
  }

  // ── Cells / chips ───────────────────────────────────────────────────────────

  /** A day/slot cell, e.g. ("Mon", "Snack") — matched on the gridcell aria-label. */
  cell(weekdayAbbr: string, slotName: string): Locator {
    return this.page.getByRole('gridcell', {
      name: `${weekdayAbbr} ${slotName}`,
    });
  }

  /** All meal chips (across the whole grid) whose recipe name contains `recipeName`. */
  mealChips(recipeName: string): Locator {
    return this.page.getByRole('button', { name: recipeName });
  }

  dayAction(name: string): Locator {
    return this.page.getByRole('button', { name, exact: true });
  }

  /** Day view: open the overflow menu of the first meal row and pick an action (swap, reset, edit, delete). */
  async dayMealMenuAction(action: string) {
    await this.page
      .getByRole('button', { name: /^actions for /i })
      .first()
      .click();
    await this.page.getByRole('menuitem', { name: action, exact: true }).click();
  }

  /** Answers the question that reverting a modified meal asks. */
  async confirmRevert() {
    const dialog = this.page.getByRole('dialog', { name: 'Revert to planned?' });
    await dialog.getByRole('button', { name: 'Revert to planned' }).click();
    await expect(dialog).toBeHidden();
  }

  async openMealAction(weekday: string, slot: string, recipeName: string, action: string) {
    await this.cell(weekday, slot).getByRole('button', { name: recipeName }).click();
    await this.page.getByRole('menuitem', { name: action, exact: true }).click();
  }

  async expectMealInDay(weekdayAbbr: string, recipeName: string) {
    const mondayCells = this.page.getByRole('gridcell', {
      name: new RegExp(`^${weekdayAbbr} `),
    });
    await expect(
      mondayCells.filter({ has: this.page.getByRole('button', { name: recipeName }) }).first(),
    ).toBeVisible({ timeout: 10000 });
  }

  async expectNoMealInDay(weekdayAbbr: string, slotName: string) {
    await expect(
      this.cell(weekdayAbbr, slotName).getByRole('button', {
        name: /add meal/i,
      }),
    ).toBeVisible({ timeout: 10000 });
  }

  // ── Add meal ────────────────────────────────────────────────────────────────

  async clickAddMeal(weekdayAbbr: string, slotName: string) {
    await this.cell(weekdayAbbr, slotName)
      .getByRole('button', { name: /add meal/i })
      .click();
    await expect(this.mealFormDialog).toBeVisible({ timeout: 5000 });
  }

  // ── Meal form ───────────────────────────────────────────────────────────────

  async fillMealForm(recipeName: string, servings?: number, notes?: string) {
    const dialog = this.mealFormDialog;

    const recipeInput = dialog.getByRole('combobox', { name: /recipe/i });
    await recipeInput.fill(recipeName);
    const suggestion = dialog.getByRole('option').filter({ hasText: recipeName }).first();
    await expect(suggestion).toBeVisible({ timeout: 5000 });
    await suggestion.click();

    if (servings !== undefined) {
      await dialog.getByLabel(/servings/i).fill(String(servings));
    }
    if (notes !== undefined) {
      await dialog.getByLabel(/notes/i).fill(notes);
    }
  }

  /** Shares the picked private recipe from the hint, which then goes away. */
  async sharePrivateRecipe() {
    const hint = this.mealFormDialog.getByText(/this recipe is private/i);
    await expect(hint).toBeVisible();
    await this.mealFormDialog.getByRole('button', { name: 'Share with household' }).click();
    await expect(hint).toBeHidden();
  }

  async submitMealForm() {
    await this.mealFormDialog.getByRole('button', { name: /add meal|save changes/i }).click();
    await expect(this.mealFormDialog).not.toBeVisible({ timeout: 10000 });
  }

  // ── Snack ───────────────────────────────────────────────────────────────────

  /** Day view only, and not on a day to come. */
  addSnackButton(): Locator {
    return this.page.getByRole('button', { name: 'Add a snack' });
  }

  /** The row of a snack is named by its products. */
  snackMenu(productName: string): Locator {
    return this.page.getByRole('button', { name: `Actions for ${productName}` });
  }

  async addSnack(productName: string, amount: number, slotName: string) {
    await this.addSnackButton().click();
    const dialog = this.page.getByRole('dialog', { name: 'Add a snack' });
    await dialog.getByLabel('Meal Type').selectOption(slotName);
    await dialog.getByRole('combobox', { name: 'Product' }).fill(productName);
    await dialog.getByRole('option', { name: productName }).click();
    await dialog.getByLabel('Amount').fill(String(amount));
    await dialog.getByRole('button', { name: 'Add snack' }).click();
    await expect(dialog).toBeHidden();
  }

  async changeSnackAmount(productName: string, amount: number) {
    await this.snackMenu(productName).click();
    await this.page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const dialog = this.page.getByRole('dialog', { name: 'Edit snack' });
    await dialog.getByLabel('Amount').fill(String(amount));
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toBeHidden();
  }

  async deleteSnack(productName: string) {
    await this.snackMenu(productName).click();
    await this.page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    const dialog = this.page.getByRole('dialog', { name: 'Delete snack' });
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  // ── Copy / Move meal ────────────────────────────────────────────────────────

  async copyToNext7Days(weekday: string, slot: string, recipeName: string) {
    await this.openMealAction(weekday, slot, recipeName, 'Copy to days…');
    const dialog = this.page.getByRole('dialog', { name: 'Copy to days' });
    await dialog.getByRole('button', { name: 'Next 7 days' }).click();
    await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  async moveToSlot(weekday: string, slot: string, recipeName: string, newSlot: string) {
    await this.openMealAction(weekday, slot, recipeName, 'Move to…');
    const dialog = this.page.getByRole('dialog', { name: 'Move meal' });
    await dialog.getByLabel('Meal Type').selectOption(newSlot);
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(dialog).toBeHidden();
  }

  /** Offered in an empty week only. */
  copyWeekBefore(): Locator {
    return this.page.getByRole('button', { name: /^copy the week before/i });
  }

  // ── Edit / Delete meal ──────────────────────────────────────────────────────
  // The chip's dropdown menu is portaled to document.body — its items are
  // queried at the page level once open.

  async openEditMeal(recipeName: string) {
    await this.mealChips(recipeName).first().click();
    await this.page.getByRole('menuitem', { name: /^edit$/i }).click();
    await expect(this.mealFormDialog).toBeVisible({ timeout: 5000 });
  }

  async deleteMeal(recipeName: string) {
    await this.mealChips(recipeName).first().click();
    await this.page.getByRole('menuitem', { name: /^delete$/i }).click();

    const dialog = this.page.getByRole('dialog');
    await expect(dialog.getByText(/delete meal/i)).toBeVisible({
      timeout: 5000,
    });
    await dialog.getByRole('button', { name: /^delete$/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
  }
}
