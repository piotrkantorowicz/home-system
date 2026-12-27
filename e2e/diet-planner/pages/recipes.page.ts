import { expect } from '@playwright/test';

import { BasePage } from './BasePage';

import type { PhotoPayload } from '../utils/recipe-photos';
import type { Page, Locator } from '@playwright/test';

export class RecipesPage extends BasePage {
  readonly createButton: Locator;
  readonly searchInput: Locator;
  readonly visibilitySelect: Locator;

  constructor(page: Page) {
    super(page);
    this.createButton = page.getByRole('link', { name: /create recipe/i });
    this.searchInput = page.getByPlaceholder(/search/i);
    this.visibilitySelect = page.getByLabel(/who can see it/i);
  }

  async goto() {
    await this.page.goto('/diet-planner/recipes');
    // Not the create button — a Guest never gets one.
    await this.searchInput.waitFor();
  }

  // ── Create ──────────────────────────────────────────────────────────────────

  async createRecipe(data: {
    name: string;
    servings: number;
    ingredients: { name: string; amount: number; unit: string }[];
    prepTime?: number;
    instructions?: string;
    visibility?: 'Private' | 'Household' | 'Public';
    photo?: string;
  }) {
    await this.createButton.click();
    await this.page.waitForURL('**/recipes/new');

    await this.page.getByLabel(/recipe name/i).fill(data.name);
    await this.page.getByLabel(/servings/i).fill(String(data.servings));

    if (data.photo) await this.photoInput().setInputFiles(data.photo);

    if (data.prepTime !== undefined) {
      await this.page.getByLabel(/prep time/i).fill(String(data.prepTime));
    }

    if (data.instructions) {
      await this.page.getByLabel(/instructions/i).fill(data.instructions);
    }

    if (data.visibility) {
      await this.visibilitySelect.selectOption(data.visibility);
    }

    for (const [index, ingredient] of data.ingredients.entries()) {
      if (index > 0) {
        await this.page.getByRole('button', { name: /add ingredient/i }).click();
      }

      // The product field is a type-ahead combobox (ProductPicker) — type the
      // name and pick the matching option from its listbox. Relying on the
      // blur-triggered "exact match" auto-commit is a race against the
      // in-flight product search, so click the option explicitly instead.
      const productInput = this.page.getByPlaceholder(/search product/i).nth(index);
      // Centre the field first so the listbox (a position:fixed popover
      // anchored just below the input) opens inside the viewport.
      await productInput.evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
      });
      await productInput.fill(ingredient.name);
      // Anchored: "Ingredient 1" must not match the option "Liquid Ingredient 1".
      const nameStart = new RegExp(`^${ingredient.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
      const option = this.page.getByRole('option', { name: nameStart }).first();
      await option.waitFor({ state: 'visible', timeout: 10000 });
      await option.click({ force: true });

      const amountInputs = this.page.getByPlaceholder('100');
      await amountInputs.nth(index).fill(String(ingredient.amount));

      await this.page
        .getByRole('combobox', { name: /^unit/i })
        .nth(index)
        .selectOption(ingredient.unit);
    }

    await this.page.getByRole('button', { name: /save|create/i }).click();
    await this.page.waitForURL(
      /\/diet-planner\/recipes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    await expect(this.page.getByRole('heading', { name: data.name, level: 1 })).toBeVisible();
    await this.goto();
  }

  // ── Search ──────────────────────────────────────────────────────────────────

  async searchFor(query: string) {
    // Typing the term that is already in the box fires no request — the list
    // is already filtered by it, so there is nothing to wait for.
    if ((await this.searchInput.inputValue()) === query) return;

    // Register the response listener BEFORE filling to avoid missing
    // a fast response that arrives between fill() and waitForResponse().
    const responsePromise = this.page.waitForResponse(
      (resp) => resp.url().includes('/api/v1/recipes') && resp.request().method() === 'GET',
      { timeout: 10_000 },
    );
    await this.searchInput.fill(query);
    await responsePromise;
  }

  // ── Read ─────────────────────────────────────────────────────────────────────

  // RecipeCard's root carries role="listitem" + aria-label={recipe.name}
  // (there is no heading in the card — the name is a plain link).
  recipeCardFor(name: string): Locator {
    return this.page.getByRole('listitem', { name });
  }

  async expectRecipeVisible(name: string) {
    await this.searchFor(name);
    await expect(this.recipeCardFor(name)).toBeVisible({ timeout: 10000 });
  }

  /** The visibility badge on the recipe card, e.g. "Private". */
  visibilityBadgeFor(name: string, visibility: string): Locator {
    return this.recipeCardFor(name).getByText(visibility, { exact: true });
  }

  /** Searches for the name and waits for the empty state: a list that still loads has no cards either. */
  async expectRecipeNotFound(name: string) {
    await this.searchFor(name);
    await expect(this.page.getByText('No recipes found')).toBeVisible();
    await expect(this.recipeCardFor(name)).toBeHidden();
  }

  // ── Row actions ────────────────────────────────────────────────────────────────
  // Edit/View/Delete live behind a "…" dropdown menu, portaled to
  // document.body by Radix — so once open, its items are queried at the page
  // level rather than scoped to the card.

  private async openCardMenu(card: Locator) {
    await card.getByRole('button', { name: /^actions$/i }).click();
  }

  /** Opens the card's "…" menu and clicks "View". */
  async viewRecipe(name: string) {
    await this.searchFor(name);
    const card = this.recipeCardFor(name);
    await expect(card).toBeVisible({ timeout: 10000 });
    await this.openCardMenu(card);
    await this.page.getByRole('menuitem', { name: /^view$/i }).click();
  }

  // ── Edit ─────────────────────────────────────────────────────────────────────

  async editRecipe(name: string) {
    await this.searchFor(name);
    const card = this.recipeCardFor(name);
    await expect(card).toBeVisible({ timeout: 10000 });
    await this.openCardMenu(card);
    await this.page.getByRole('menuitem', { name: /^edit$/i }).click();
    await this.page.waitForURL(/\/edit$/);
  }

  async updateIngredientAmount(name: string, amount: number) {
    const products = this.page.getByPlaceholder(/search product/i);
    for (let index = 0; index < (await products.count()); index++) {
      if ((await products.nth(index).inputValue()) === name) {
        await this.page.getByPlaceholder('100').nth(index).fill(String(amount));
        return;
      }
    }
    throw new Error(`Ingredient not found: ${name}`);
  }

  // ── Photo ────────────────────────────────────────────────────────────────────

  async gotoRecipe(id: string, name: string) {
    await this.page.goto(`/diet-planner/recipes/${id}`);
    await expect(this.page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }

  async gotoEdit(id: string) {
    await this.page.goto(`/diet-planner/recipes/${id}/edit`);
    await expect(this.photoInput()).toBeAttached();
  }

  /** The form's visually hidden file input; its label is "Replace photo" once a photo is shown. */
  photoInput(): Locator {
    return this.page.getByLabel(/^(add|replace) photo$/i);
  }

  detailPhoto(name: string): Locator {
    return this.page.getByRole('img', { name: `Photo of ${name}`, exact: true });
  }

  /**
   * The library card thumbnail is decorative (alt="", aria-hidden), so it has no accessible
   * name; it is the card's only element with an empty alt text.
   */
  thumbnailFor(name: string): Locator {
    return this.recipeCardFor(name).getByAltText('', { exact: true });
  }

  photoError(): Locator {
    return this.page.getByRole('group', { name: 'Recipe photo' }).getByRole('alert');
  }

  /** Selects a file in the edit form and saves it; resolves once the photo PUT has answered. */
  async uploadPhoto(file: string | PhotoPayload) {
    await this.photoInput().setInputFiles(file);
    const response = this.page.waitForResponse(
      (resp) => /\/recipes\/[^/]+\/image$/.test(resp.url()) && resp.request().method() === 'PUT',
    );
    await this.page.getByRole('button', { name: /^update recipe$/i }).click();
    return response;
  }

  async removePhoto() {
    await this.page.getByRole('button', { name: 'Remove', exact: true }).click();
    await this.page
      .getByRole('dialog')
      .getByRole('button', { name: /^remove photo$/i })
      .click();
    await expect(this.page.getByText(/photo will be removed/i)).toBeVisible();
    await this.page.getByRole('button', { name: /^update recipe$/i }).click();
    await this.page.waitForURL(/\/recipes\/[0-9a-f-]{36}$/i);
  }

  // ── Delete ───────────────────────────────────────────────────────────────────

  async deleteRecipe(name: string) {
    await this.searchFor(name);
    const card = this.recipeCardFor(name);
    await expect(card).toBeVisible({ timeout: 10000 });
    await this.openCardMenu(card);
    await this.page.getByRole('menuitem', { name: /^delete$/i }).click();

    const dialog = this.page.getByRole('dialog');
    await expect(dialog.getByText(/delete recipe/i)).toBeVisible({ timeout: 5000 });
    await dialog.getByRole('button', { name: /^delete$/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
  }
}
