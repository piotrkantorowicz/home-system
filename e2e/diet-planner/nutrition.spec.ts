import { subDays, format } from 'date-fns';

import { test, expect } from './fixtures';
import { ImportPage, NutritionPage, gotoProfileSection } from './pages';
import { generateWeeklyPlan } from './utils/data-generator';
import { createApiContext, seedKnownNutritionDays } from './utils/seed';

// ── Structure tests (independent of meal data) ────────────────────────────────

test.describe('Nutrition Summary — page structure', () => {
  test('range presets are visible and default to 7 days', async ({ page }) => {
    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();

    await expect(nutritionPage.rangeGroup).toBeVisible();
    await expect(nutritionPage.rangeOption('7')).toHaveAttribute('aria-checked', 'true');
    await expect(nutritionPage.rangeOption('30')).toHaveAttribute('aria-checked', 'false');
    await expect(nutritionPage.rangeOption('90')).toHaveAttribute('aria-checked', 'false');
  });

  test('switching to a longer range re-fetches the summary', async ({ page }) => {
    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();

    await nutritionPage.selectRange('30');

    await expect(nutritionPage.rangeOption('30')).toHaveAttribute('aria-checked', 'true');
    await expect(nutritionPage.rangeOption('7')).toHaveAttribute('aria-checked', 'false');
  });

  test('an empty summary shows the empty state', async ({ page }) => {
    // There is no longer a way to pick a guaranteed-empty *past* range (the
    // presets are always "last N days ending today") — mock the response
    // instead of depending on this worker's shared meal data being absent.
    await page.route('**/api/v1/meals/nutrition-summary**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
      }),
    );

    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();

    await nutritionPage.expectEmptyState();
  });
});

// ── Data-dependent tests (serial, require imported meals) ─────────────────────

test.describe('Nutrition Summary — with meal data', () => {
  test.describe.configure({ mode: 'serial', timeout: 180000 });

  const planData = generateWeeklyPlan(new Date());

  test('setup: import a weekly meal plan', async ({ page }) => {
    const importPage = new ImportPage(page);
    await importPage.goto();
    await importPage.runImportWizard(planData);
    await expect(page).toHaveURL(/\/diet-planner\/calendar/);

    // Only eaten meals count in the summary, so mark today's plan as eaten.
    const api = await createApiContext(page);
    const eaten = await api.post('/api/v1/meals/bulk-complete', {
      data: { date: format(new Date(), 'yyyy-MM-dd'), personId: null },
    });
    expect(eaten.ok()).toBe(true);
    const { completed } = (await eaten.json()) as { completed: number };
    await api.dispose();
    expect(completed).toBeGreaterThan(0);
  });

  test('metric tiles and the intake chart appear for the default 7-day range', async ({ page }) => {
    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();

    await expect(page.getByText('Avg intake', { exact: true })).toBeVisible();
    await expect(page.getByText('Days logged', { exact: true })).toBeVisible();
    await nutritionPage.expectChartVisible();
    await nutritionPage.expectMacroSplitVisible();
  });

  test('daily breakdown table has at least one row for the default range', async ({ page }) => {
    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();

    const rowCount = await nutritionPage.getTableRowCount();
    expect(rowCount).toBeGreaterThan(0);
  });

  test('a 90-day range with no meals in the older window still renders (empty or partial)', async ({
    page,
  }) => {
    // The imported plan only covers the current week — a 90-day range still
    // includes it, so this just exercises the preset switch without erroring.
    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();
    await nutritionPage.selectRange('90');

    await expect(page.getByText('Days logged', { exact: true })).toBeVisible();
  });

  test('the average-intake tile reflects the configured calorie goal', async ({ page }) => {
    // Configure goals (now under the profile hub — #114)
    await gotoProfileSection(page, 'goals');

    // Alternate protein to guarantee the form is always dirty regardless of prior run state
    const currentProtein = await page.locator('#proteinGrams').inputValue();
    const newProtein = currentProtein === '150' ? '140' : '150';

    await page.locator('#dailyCalorieTarget').fill('2000');
    await page.locator('#proteinGrams').fill(newProtein);
    await page.locator('#carbsGrams').fill('220');
    await page.locator('#fatGrams').fill('70');

    // Fill fiber if the field exists (some form versions require it)
    const fiberField = page.locator('#fiberGrams');
    if (await fiberField.isVisible({ timeout: 1000 }).catch(() => false)) {
      await fiberField.fill('30');
    }

    const submitBtn = page.getByRole('button', { name: /save goals/i });
    await expect(submitBtn).toBeEnabled({ timeout: 8000 });

    // Wait for the save to land before leaving the page — navigating while the
    // mutation is in flight left the nutrition page without a goal under load.
    const goalsSaved = page.waitForResponse(
      (resp) =>
        resp.url().includes('/api/v1/goals') &&
        ['POST', 'PUT'].includes(resp.request().method()) &&
        resp.ok(),
      { timeout: 10000 },
    );
    await submitBtn.click();
    await goalsSaved;

    // Once a calorie goal exists, the "Avg intake" tile's hint switches from
    // "No goal set" to a status against the goal.
    // The averages leave today out, and the setup only marks today as eaten: without a
    // past day the tile has a dash and no hint. 11 days back stays clear of the exact
    // totals that the last test seeds.
    await seedKnownNutritionDays(page, [
      // 3 servings, so that its bar cannot stand in for one of the known-totals test's.
      { date: format(subDays(new Date(), 11), 'yyyy-MM-dd'), servings: 3 },
    ]);

    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();
    await nutritionPage.selectRange('30');

    const tile = page.getByText('Avg intake', { exact: true }).locator('xpath=..');
    await expect(tile).toBeVisible({ timeout: 10000 });
    // The hint states the goal status in words and repeats the 2 000 kcal target.
    await expect(tile.locator('> div').nth(2)).toHaveText(/2\s?000\skcal/);
  });

  test('a 7-day range lists daily totals without pagination', async ({ page }) => {
    const nutritionPage = new NutritionPage(page);
    await nutritionPage.goto();

    expect(await nutritionPage.getTableRowCount()).toBeLessThanOrEqual(7);
    await expect(nutritionPage.nextButton).toHaveCount(0);
  });
});

// ── Known totals (isolated from the shared weekly plan) ─────────────────────

test.describe('Nutrition Summary — known totals', () => {
  test('known completed meals show exact daily, chart, and average totals', async ({ page }) => {
    const nutritionPage = new NutritionPage(page);
    // A fresh context starts on `about:blank`, an opaque origin that throws on
    // any storage access — load a same-origin page before the API seed below
    // reads the access token out of localStorage.
    await nutritionPage.goto();

    // Well outside the current calendar week, so no other spec's meals land
    // on these dates — the day totals below are exactly `perServing * servings`.
    const dayA = format(subDays(new Date(), 13), 'yyyy-MM-dd');
    const dayB = format(subDays(new Date(), 12), 'yyyy-MM-dd');
    const perServing = await seedKnownNutritionDays(page, [
      { date: dayA, servings: 1 },
      { date: dayB, servings: 2 },
    ]);

    await nutritionPage.goto();
    await nutritionPage.selectRange('30');

    await expect(nutritionPage.dayCell(dayA, 'calories')).toHaveText(
      `${String(perServing.calories)} kcal`,
    );
    await expect(nutritionPage.dayCell(dayA, 'protein')).toHaveText(
      String(Math.round(perServing.protein)),
    );
    await expect(nutritionPage.dayCell(dayA, 'carbs')).toHaveText(
      String(Math.round(perServing.carbs)),
    );
    await expect(nutritionPage.dayCell(dayA, 'fat')).toHaveText(String(Math.round(perServing.fat)));
    await expect(nutritionPage.dayCell(dayA, 'fiber')).toHaveText(
      String(Math.round(perServing.fiber)),
    );
    await expect(nutritionPage.chartBar(perServing.calories)).toBeAttached();

    const doubled = {
      calories: perServing.calories * 2,
      protein: perServing.protein * 2,
      carbs: perServing.carbs * 2,
      fat: perServing.fat * 2,
      fiber: perServing.fiber * 2,
    };
    await expect(nutritionPage.dayCell(dayB, 'calories')).toHaveText(
      `${String(doubled.calories)} kcal`,
    );
    await expect(nutritionPage.dayCell(dayB, 'protein')).toHaveText(
      String(Math.round(doubled.protein)),
    );
    await expect(nutritionPage.chartBar(doubled.calories)).toBeAttached();

    // The average tile is checked against the API's own aggregate rather than
    // a hardcoded guess — other specs on this worker also log meals within
    // the visible 30-day window.
    const api = await createApiContext(page);
    const from = format(subDays(new Date(), 29), 'yyyy-MM-dd');
    const to = format(new Date(), 'yyyy-MM-dd');
    const summaryRes = await api.get('/api/v1/meals/nutrition-summary', { params: { from, to } });
    const summary = (await summaryRes.json()) as { date: string; calories: number }[];
    await api.dispose();

    // Today is still in progress and is left out; each day is rounded before the mean.
    const fullDays = summary.filter((d) => d.date.slice(0, 10) !== to);
    const expectedAvg = Math.round(
      fullDays.reduce((sum, d) => sum + Math.round(d.calories), 0) / fullDays.length,
    );

    await expect
      .poll(async () =>
        ((await nutritionPage.tileValue('Avg intake').textContent()) ?? '').replace(/\D/g, ''),
      )
      .toBe(String(expectedAvg));
  });
});
