import { test, expect } from '../diet-planner/fixtures';

import { archiveTrackedEnvelopes, createEnvelope, ensureBudget, today } from './utils/seed';

/**
 * A synthetic mBank export (UTF-8 is accepted alongside Windows-1250). The account number is new
 * every run, so the fingerprint source keys never match an earlier run's import; the amounts are
 * new too, so no earlier expense shows up as a possible duplicate.
 */
function mbankStatement(run: string, rows: { merchant: string; amount: string }[]): Buffer {
  const day = today();
  const period = day.split('-').reverse().join('.');
  const account = Array.from(crypto.getRandomValues(new Uint8Array(26)), (b) => b % 10).join('');
  const lines = [
    'mBank S.A. Bankowość Detaliczna;',
    '#Za okres:;',
    `${period};${period};`,
    '#Waluta;',
    'PLN;',
    '#Numer rachunku;',
    `${account};`,
    ';',
    '#Data księgowania;#Data operacji;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;',
    ...rows.map(
      (r) =>
        `${day};${day};ZAKUP PRZY UŻYCIU KARTY;"${r.merchant} ${run} /WARSZAWA DATA TRANSAKCJI: ${day}";;'';-${r.amount.replace('.', ',')};0,00;`,
    ),
    ';',
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8');
}

// Each worker owns its own household, so the envelope and its imports never cross workers.
test.describe('Budget statement import', () => {
  test.afterEach(async ({ page }) => archiveTrackedEnvelopes(page));

  test('owner imports a statement into an envelope, and the same file again imports nothing', async ({
    page,
  }) => {
    const run = Date.now().toString(36).toUpperCase();
    const cents = String(10 + (Date.now() % 89));
    const rows = [
      { merchant: 'E2E APTEKA', amount: `${String(100 + (Date.now() % 400))}.${cents}` },
      { merchant: 'E2E SKLEP', amount: `${String(500 + (Date.now() % 400))}.${cents}` },
    ];
    const file = { name: 'mbank.csv', mimeType: 'text/csv', buffer: mbankStatement(run, rows) };
    const envelope = `E2E import ${run}`;

    await page.goto('/budget');
    await ensureBudget(page);
    await createEnvelope(page, envelope, 'Household');

    await page.goto('/budget/expenses');
    await page.getByRole('link', { name: 'Import statement', exact: true }).click();
    const form = page.getByRole('form', { name: 'Import bank statement', exact: true });
    await form
      .getByLabel('Envelope', { exact: true })
      .selectOption({ label: `${envelope} · shared` });
    await form.getByLabel('Statement file', { exact: true }).setInputFiles(file);
    // Household funds keep the journey independent of other members.
    await form.getByLabel('Paid from', { exact: true }).selectOption('HouseholdFunds');
    await form.getByRole('button', { name: 'Preview', exact: true }).click();

    const review = page.getByRole('region', { name: 'Statement rows', exact: true });
    await expect(review.getByText('New', { exact: true })).toHaveCount(2);
    await review
      .getByRole('combobox', { name: new RegExp(`Category for E2E APTEKA ${run}`) })
      .selectOption('Health');
    await review.getByRole('button', { name: 'Import 2 expenses', exact: true }).click();

    await expect(page.getByText('2 expenses imported', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'View expenses', exact: true }).click();
    await expect(page).toHaveURL(`/budget/expenses?month=${today().slice(0, 7)}`);
    for (const { amount } of rows) {
      await expect(
        page.getByRole('link', { name: new RegExp(amount.replace('.', '\\.')) }).first(),
      ).toBeVisible();
    }

    // The same statement again: every row is already imported, so nothing can be confirmed.
    await page.getByRole('link', { name: 'Import statement', exact: true }).click();
    await form
      .getByLabel('Envelope', { exact: true })
      .selectOption({ label: `${envelope} · shared` });
    await form.getByLabel('Statement file', { exact: true }).setInputFiles(file);
    await form.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(review.getByText('Already imported', { exact: true })).toHaveCount(2);
    for (const checkbox of await review.getByRole('checkbox').all()) {
      await expect(checkbox).toBeDisabled();
    }
    await expect(
      review.getByRole('button', { name: 'Import 0 expenses', exact: true }),
    ).toBeDisabled();
  });

  test('a long statement is reviewed and imported from the bar, and a too long one says why', async ({
    page,
  }) => {
    const run = Date.now().toString(36).toUpperCase();
    const cents = String(10 + (Date.now() % 89));
    // A wide base: amounts of an earlier run within two days would turn every row into a duplicate.
    const base = 10_000 + (Date.now() % 900_000);
    const statement = (count: number) => ({
      name: 'mbank.csv',
      mimeType: 'text/csv',
      buffer: mbankStatement(
        run,
        Array.from({ length: count }, (_, i) => ({
          merchant: `E2E ROW ${String(i)}`,
          amount: `${String(base + i)}.${cents}`,
        })),
      ),
    });
    const envelope = `E2E long ${run}`;

    await page.goto('/budget');
    await ensureBudget(page);
    await createEnvelope(page, envelope, 'Household');

    await page.goto('/budget/import');
    const form = page.getByRole('form', { name: 'Import bank statement', exact: true });
    await form
      .getByLabel('Envelope', { exact: true })
      .selectOption({ label: `${envelope} · shared` });
    await form.getByLabel('Paid from', { exact: true }).selectOption('HouseholdFunds');

    await form.getByLabel('Statement file', { exact: true }).setInputFiles(statement(1001));
    await form.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(/This file has 1\s001 rows/);

    await form.getByLabel('Statement file', { exact: true }).setInputFiles(statement(40));
    await form.getByRole('button', { name: 'Preview', exact: true }).click();
    const review = page.getByRole('region', { name: 'Statement rows', exact: true });
    const bar = review.getByRole('group', { name: 'Selected rows', exact: true });
    // In view at the top of the page, with forty rows below.
    await expect(bar).toBeInViewport();

    await review.getByRole('button', { name: 'Unselect all shown', exact: true }).click();
    // Anchored: "40 rows selected" contains the same words.
    await expect(bar).toContainText(/^0 rows selected/);
    await review.getByRole('button', { name: 'Select all shown', exact: true }).click();
    await review
      .getByRole('combobox', { name: 'Category for the selected rows', exact: true })
      .selectOption('Health');
    await review.getByRole('button', { name: 'Apply to 40 rows', exact: true }).click();
    await expect(review.getByRole('combobox', { name: /Category for E2E ROW 39 / })).toHaveValue(
      'Health',
    );

    await review.getByRole('radio', { name: 'Duplicates (0)', exact: true }).click();
    await expect(bar).toContainText('40 of them are hidden by the filter');

    // The last control the keyboard reaches is not left under the bar.
    await review.getByRole('radio', { name: 'All (40)', exact: true }).click();
    const last = review.getByRole('textbox', { name: /Description for E2E ROW 39 / });
    // Reached with the keyboard from the control before it, so that the page scrolls as it would.
    await review.getByRole('checkbox', { name: /Import E2E ROW 39 / }).focus();
    await page.keyboard.press('Tab');
    await expect(last).toBeFocused();
    // In view is not enough: a box under the bar is "in the viewport" too.
    await expect
      .poll(async () => {
        const [field, foot] = await Promise.all([last.boundingBox(), bar.boundingBox()]);
        return field && foot ? foot.y - (field.y + field.height) : -1;
      })
      .toBeGreaterThanOrEqual(0);

    await bar.getByRole('button', { name: 'Import 40 expenses', exact: true }).click();
    await expect(page.getByText('40 expenses imported', { exact: true })).toBeVisible();
  });
});
