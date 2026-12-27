import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { createWrapper } from '../../../../test/utils/queryWrapper';

import { MealOverrideDialog } from './MealOverrideDialog';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const meal = { id: 'm1', status: 'Planned', actualRecipe: null, actualProducts: [] };

describe('MealOverrideDialog', () => {
  it('offers the supported units instead of free text', async () => {
    const user = userEvent.setup();
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <HouseholdWrapper>
          <ToastProvider>
            <MealOverrideDialog open onClose={vi.fn()} meal={meal} />
          </ToastProvider>
        </HouseholdWrapper>
      </Wrapper>,
    );

    await user.click(screen.getByRole('button', { name: /add_products.add_button/ }));
    const unit = screen.getByRole('combobox', { name: 'override_dialog.unit' });
    await user.selectOptions(unit, 'piece');

    expect(unit.tagName).toBe('SELECT');
    expect(unit).toHaveValue('piece');
    expect(screen.getAllByRole('option', { name: /product_form\.units\./ })).toHaveLength(11);
  });

  it('finds the recipe and products whatever the letter case, and sends their ids', async () => {
    const BASE = 'http://localhost:5050';
    let sent: unknown;
    server.use(
      http.get(`${BASE}/api/v1/recipes`, () =>
        HttpResponse.json({ items: [{ id: 'r1', name: 'Oatmeal' }] }),
      ),
      http.get(`${BASE}/api/v1/products`, () =>
        HttpResponse.json({ items: [{ id: 'p1', name: 'Banana' }] }),
      ),
      http.patch(`${BASE}/api/v1/meals/m1/override`, async ({ request }) => {
        sent = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <HouseholdWrapper>
          <ToastProvider>
            <MealOverrideDialog open onClose={vi.fn()} meal={meal} />
          </ToastProvider>
        </HouseholdWrapper>
      </Wrapper>,
    );
    // The list must not cover the dialog before the person goes to the field.
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await user.type(
      screen.getByRole('combobox', { name: 'override_dialog.replace_recipe.heading' }),
      'oat',
    );
    await user.click(await screen.findByRole('option', { name: 'Oatmeal' }));
    await user.click(screen.getByRole('button', { name: /add_products.add_button/ }));
    await user.type(screen.getByRole('combobox', { name: 'override_dialog.product' }), 'ban');
    await user.click(await screen.findByRole('option', { name: 'Banana' }));
    await user.type(screen.getByRole('spinbutton', { name: 'override_dialog.amount' }), '2');
    await user.click(screen.getByRole('button', { name: 'override_dialog.submit' }));

    await vi.waitFor(() => {
      expect(sent).toEqual({
        actualRecipeId: 'r1',
        actualProducts: [{ productId: 'p1', amount: 2, unit: 'g' }],
      });
    });
  });

  it('does not save while a typed name is not picked or a product has no amount', async () => {
    const BASE = 'http://localhost:5050';
    server.use(
      http.get(`${BASE}/api/v1/recipes`, () =>
        HttpResponse.json({ items: [{ id: 'r1', name: 'Oatmeal' }] }),
      ),
      http.get(`${BASE}/api/v1/products`, () =>
        HttpResponse.json({ items: [{ id: 'p1', name: 'Banana' }] }),
      ),
    );
    const user = userEvent.setup();
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <HouseholdWrapper>
          <ToastProvider>
            <MealOverrideDialog open onClose={vi.fn()} meal={meal} />
          </ToastProvider>
        </HouseholdWrapper>
      </Wrapper>,
    );
    const submit = screen.getByRole('button', { name: 'override_dialog.submit' });
    const recipe = screen.getByRole('combobox', { name: 'override_dialog.replace_recipe.heading' });

    await user.click(screen.getByRole('button', { name: /add_products.add_button/ }));
    await user.type(screen.getByRole('combobox', { name: 'override_dialog.product' }), 'ban');
    await user.click(await screen.findByRole('option', { name: 'Banana' }));
    expect(submit).toBeDisabled();
    await user.type(screen.getByRole('spinbutton', { name: 'override_dialog.amount' }), '2');
    expect(submit).toBeEnabled();
    const hint = screen.getAllByRole('status').find((element) => element.textContent === '');
    expect(hint).toBeDefined();

    await user.type(screen.getByRole('spinbutton', { name: 'override_dialog.amount' }), '00000');
    expect(submit).toBeDisabled();
    expect(hint).toHaveTextContent('Banana: form_errors.max_value');
    expect(screen.getByRole('spinbutton', { name: 'override_dialog.amount' })).toBeInvalid();
    await user.type(
      screen.getByRole('spinbutton', { name: 'override_dialog.amount' }),
      '{Backspace}',
    );
    expect(submit).toBeEnabled();

    await user.type(recipe, 'Oatmeal');
    expect(submit).toBeDisabled();
    expect(hint).toHaveTextContent('override_dialog.validation.incomplete');
    await user.click(await screen.findByRole('option', { name: 'Oatmeal' }));
    expect(submit).toBeEnabled();
  });
});
