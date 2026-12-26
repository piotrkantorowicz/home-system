import { test, expect } from './fixtures';
import { ProductsPage } from './pages';
import { createApiContext } from './utils/seed';

test.describe('Products', () => {
  test('user can create a product with nutrition values', async ({ page }) => {
    const productsPage = new ProductsPage(page);
    await productsPage.goto();

    const productName = `E2E Product ${Date.now()}`;

    await productsPage.createProduct({
      name: productName,
      calories: 150,
      protein: 12,
      carbs: 18,
      fat: 6,
    });

    await expect(page).toHaveURL('/diet-planner/products');
    await productsPage.expectProductVisible(productName);
  });

  test('user can search for products by name', async ({ page }) => {
    const productsPage = new ProductsPage(page);
    await productsPage.goto();

    await productsPage.searchFor('chicken');

    // Either results are visible or an empty state is shown
    const table = page.getByRole('table');
    const emptyMessage = page.getByText(/no products/i);
    await expect(table.or(emptyMessage).first()).toBeVisible({ timeout: 10000 });
  });

  test('product form shows required-field error when name is empty', async ({ page }) => {
    const productsPage = new ProductsPage(page);
    await productsPage.goto();
    await productsPage.createButton.click();

    await page.getByRole('button', { name: /save|create/i }).click();

    await expect(page.getByText(/this field is required/i).first()).toBeVisible();
  });

  test('user can edit an existing product', async ({ page }) => {
    const productsPage = new ProductsPage(page);
    await productsPage.goto();

    const productName = `Edit Product ${Date.now()}`;

    await productsPage.createProduct({
      name: productName,
      calories: 100,
      protein: 5,
      carbs: 10,
      fat: 3,
    });
    await productsPage.editProduct(productName, { calories: 250 });

    // After edit, the detail page shows the updated calorie value
    await expect(page.getByText(/250/)).toBeVisible();
  });

  test('user can delete a product and it disappears from the list', async ({ page }) => {
    const productsPage = new ProductsPage(page);
    await productsPage.goto();

    const productName = `Delete Product ${Date.now()}`;
    await productsPage.createProduct({
      name: productName,
      calories: 80,
      protein: 4,
      carbs: 8,
      fat: 2,
    });

    await productsPage.deleteProduct(productName);

    await productsPage.goto();
    await productsPage.expectProductNotVisible(productName);
  });

  test('the list shows rows on narrow screens and a table that fits on wider ones', async ({
    page,
  }) => {
    const productsPage = new ProductsPage(page);
    await productsPage.goto();
    // Long, private and without macros: the widest name cell, with both badges.
    const name = `E2E wholegrain sourdough rye bread with seeds ${String(Date.now())}`;
    const api = await createApiContext(page);
    let productId: string | undefined;
    try {
      const created = await api.post('/api/v1/products', {
        data: { name, defaultUnit: 'g', visibility: 'Private' },
      });
      expect(created.ok(), `seed product: ${String(created.status())}`).toBe(true);
      productId = (await created.json()) as string;

      const main = page.getByRole('main');
      const list = main.getByRole('list', { name: 'Products' });
      const table = main.locator('table');
      await page.goto(`/diet-planner/products?search=${encodeURIComponent(name)}`);

      for (const width of [390, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(list.getByRole('link', { name })).toBeVisible();
        await expect(table).toBeHidden();
      }

      await page.setViewportSize({ width: 1104, height: 900 });
      await expect(table.getByRole('link', { name })).toBeVisible();
      await expect(list).toBeHidden();
      await expect
        .poll(() => table.locator('..').evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(0);
    } finally {
      if (productId) await api.delete(`/api/v1/products/${productId}`);
      await api.dispose();
    }
  });
});
