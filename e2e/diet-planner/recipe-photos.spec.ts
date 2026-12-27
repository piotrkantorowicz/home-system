import { test, expect } from './fixtures';
import { RecipesPage } from './pages';
import {
  MALFORMED_PHOTO,
  OVERSIZED_PHOTO,
  PHOTO_A,
  PHOTO_B,
  deleteRecipe,
  photoSnapshot,
  photoStatus,
  putPhoto,
  seedPhotoRecipe,
} from './utils/recipe-photos';
import { seedProducts } from './utils/seed';

// Requires the stack to run with recipe image storage — see docs/e2e/README.md.
test.describe('Recipe photos', () => {
  const stamp = Date.now();

  test('owner creates a recipe with a photo, replaces and removes it, and deletes the recipe', async ({
    page,
  }) => {
    const recipes = new RecipesPage(page);
    const ingredient = `Photo base ${stamp}`;
    const name = `Photo lifecycle ${stamp}`;
    await recipes.goto();
    await seedProducts(page, [ingredient]);
    await recipes.createRecipe({
      name,
      servings: 1,
      ingredients: [{ name: ingredient, amount: 100, unit: 'g' }],
      photo: PHOTO_A,
    });

    // Created with its photo: shown on the detail page, without controls, and as a thumbnail.
    await recipes.viewRecipe(name);
    await expect(recipes.detailPhoto(name)).toBeVisible();
    await expect(recipes.photoInput()).toHaveCount(0);
    const id = new URL(page.url()).pathname.split('/').pop() ?? '';
    const { version: firstVersion } = await photoSnapshot(page, id);
    await recipes.goto();
    await recipes.searchFor(name);
    await expect(recipes.thumbnailFor(name)).toBeVisible();

    // Replace: a new immutable revision, still shown after a reload.
    await recipes.gotoEdit(id);
    await expect(recipes.photoInput()).toHaveAccessibleName(/^replace photo$/i);
    const second = await recipes.uploadPhoto(PHOTO_B);
    expect(second.status()).toBe(200);
    const { version: secondVersion } = (await second.json()) as { version: string };
    expect(secondVersion).not.toBe(firstVersion);
    await recipes.gotoRecipe(id, name);
    await expect(recipes.detailPhoto(name)).toBeVisible();

    // Remove: gone from detail, library and the API.
    await recipes.gotoEdit(id);
    await recipes.removePhoto();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect(recipes.detailPhoto(name)).toHaveCount(0);
    expect(await photoStatus(page, id)).toBe(404);
    await recipes.gotoEdit(id);
    await expect(recipes.photoInput()).toHaveAccessibleName(/^add photo$/i);
    await recipes.goto();
    await recipes.searchFor(name);
    await expect(recipes.recipeCardFor(name)).toBeVisible();
    await expect(recipes.thumbnailFor(name)).toHaveCount(0);

    // Delete: a recipe with a photo takes its photo with it.
    await recipes.gotoEdit(id);
    expect((await recipes.uploadPhoto(PHOTO_A)).status()).toBe(200);
    await recipes.goto();
    await recipes.deleteRecipe(name);
    await recipes.expectRecipeNotFound(name);
    expect(await photoStatus(page, id)).toBe(404);
    expect(await photoStatus(page, id, 'thumbnail')).toBe(404);
  });

  test('rejected uploads keep the previous photo and the recipe usable', async ({ page }) => {
    const recipes = new RecipesPage(page);
    await recipes.goto();
    const recipe = await seedPhotoRecipe(page, `Photo rejects ${stamp}`, 'Private');
    try {
      expect(await putPhoto(page, recipe.id)).toBe(200);
      const original = await photoSnapshot(page, recipe.id);
      expect(original.version).toBeTruthy();
      await recipes.gotoEdit(recipe.id);
      await expect(recipes.detailPhoto(recipe.name)).toBeVisible();

      // Malformed bytes pass the browser's type check; the server refuses them.
      const malformed = await recipes.uploadPhoto(MALFORMED_PHOTO);
      expect(malformed.status()).toBeGreaterThanOrEqual(400);
      expect(malformed.status()).toBeLessThan(500);
      await expect(recipes.photoError()).toHaveText(/recipe was saved.*could not be accepted/i);
      await page.getByRole('button', { name: /^keep current photo$/i }).click();
      await expect(recipes.detailPhoto(recipe.name)).toBeVisible();
      expect(await photoSnapshot(page, recipe.id)).toEqual(original);

      // Oversized input never leaves the browser, and the server refuses it on its own too.
      await recipes.photoInput().setInputFiles(OVERSIZED_PHOTO);
      await expect(recipes.photoError()).toHaveText(/could not be accepted/i);
      await expect(recipes.detailPhoto(recipe.name)).toBeVisible();
      const oversized = await putPhoto(page, recipe.id, OVERSIZED_PHOTO);
      expect([400, 413]).toContain(oversized);

      await recipes.gotoRecipe(recipe.id, recipe.name);
      await expect(recipes.detailPhoto(recipe.name)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Add to plan', exact: true })).toBeEnabled();
      // Same revision, same bytes: neither rejection published anything.
      expect(await photoSnapshot(page, recipe.id)).toEqual(original);
    } finally {
      await deleteRecipe(page, recipe.id);
    }
  });

  test('a recipe without a photo shows the placeholder and keeps Add to plan', async ({ page }) => {
    const recipes = new RecipesPage(page);
    await recipes.goto();
    const recipe = await seedPhotoRecipe(page, `No photo ${stamp}`, 'Private');
    try {
      await recipes.goto();
      await recipes.searchFor(recipe.name);
      await expect(recipes.recipeCardFor(recipe.name).getByTestId('recipe-image')).toBeVisible();
      await expect(recipes.thumbnailFor(recipe.name)).toHaveCount(0);

      await recipes.viewRecipe(recipe.name);
      await expect(page.getByTestId('recipe-image')).toBeVisible();
      await expect(recipes.detailPhoto(recipe.name)).toHaveCount(0);
      await expect(page.getByText(/photo unavailable/i)).toHaveCount(0);
      await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
      await expect(page.getByRole('dialog').getByLabel('Recipe', { exact: true })).toHaveValue(
        recipe.name,
      );
    } finally {
      await deleteRecipe(page, recipe.id);
    }
  });
});
