import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MealForm } from './MealForm';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';
import { createWrapper } from '@/test/utils/queryWrapper';

const BASE = 'http://localhost:5050';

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

const recipe = {
  id: 'r1',
  name: 'Oatmeal',
  description: 'Warm',
  instructions: 'Cook',
  servings: 2,
  prepTimeMinutes: 10,
  isOwner: true,
  visibility: 'Private',
  ingredients: [{ id: 'i1', productId: 'p1', productName: 'Oats', amount: 50, unit: 'g' }],
};
let served = recipe;

function renderForm() {
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <ToastProvider>
        <HouseholdWrapper>
          <MemoryRouter>
            <MealForm
              open
              mode="create"
              onClose={vi.fn()}
              onSubmit={vi.fn().mockResolvedValue(true)}
              assignees={[
                { value: '', name: 'Me' },
                { value: 'adult-1', name: 'Alex' },
              ]}
              initialValues={{
                recipeId: 'r1',
                recipeName: 'Oatmeal',
                servings: 1,
                notes: '',
                mealSlotId: '',
                date: '2026-01-15',
              }}
            />
          </MemoryRouter>
        </HouseholdWrapper>
      </ToastProvider>
    </Wrapper>,
  );
}

const planFor = (name: string) =>
  userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'meal_form.person_label' }),
    screen.getByRole('option', { name }),
  );
const share = () => screen.findByRole('button', { name: 'meal_form.private_recipe_share' });

describe('MealForm — private recipe for another person', () => {
  beforeEach(() => {
    served = recipe;
    server.use(
      http.get(`${BASE}/api/v1/meal-schedule`, () => HttpResponse.json({ id: 's', slots: [] })),
      http.get(`${BASE}/api/v1/recipes`, () => HttpResponse.json({ items: [] })),
      http.get(`${BASE}/api/v1/recipes/r1`, () => HttpResponse.json(served)),
    );
  });

  it('warns only while the meal is for somebody else', async () => {
    renderForm();
    expect(screen.queryByText('meal_form.private_recipe_hint')).not.toBeInTheDocument();

    await planFor('Alex');
    expect(await screen.findByText('meal_form.private_recipe_hint')).toBeInTheDocument();

    await planFor('Me');
    expect(screen.queryByText('meal_form.private_recipe_hint')).not.toBeInTheDocument();
  });

  it('shares the recipe as it is on the server, and the warning goes away', async () => {
    const sent: unknown[] = [];
    server.use(
      http.put(`${BASE}/api/v1/recipes/r1`, async ({ request }) => {
        sent.push(await request.json());
        served = { ...served, visibility: 'Household' };
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderForm();
    await planFor('Alex');
    const button = await share();
    served = { ...recipe, name: 'Renamed meanwhile' };
    await userEvent.click(button);

    expect(await screen.findByText('meal_form.private_recipe_shared')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        name: 'Renamed meanwhile',
        description: 'Warm',
        instructions: 'Cook',
        servings: 2,
        prepTimeMinutes: 10,
        visibility: 'Household',
        ingredients: [{ productId: 'p1', amount: 50, unit: 'g' }],
      },
    ]);
    await waitFor(() => {
      expect(screen.queryByText('meal_form.private_recipe_hint')).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText('meal_form.servings_label')).toHaveFocus();
  });

  it('keeps the focus and sends one request while sharing', async () => {
    let requests = 0;
    server.use(
      http.put(`${BASE}/api/v1/recipes/r1`, () => {
        requests += 1;
        return new Promise<never>(() => undefined);
      }),
    );
    renderForm();
    await planFor('Alex');
    const button = await share();
    await userEvent.click(button);
    await waitFor(() => {
      expect(requests).toBe(1);
    });

    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    expect(requests).toBe(1);
  });

  it('does not narrow a recipe that was made public in the meantime', async () => {
    const put = vi.fn();
    server.use(
      http.put(`${BASE}/api/v1/recipes/r1`, () => {
        put();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderForm();
    await planFor('Alex');
    const button = await share();
    served = { ...recipe, visibility: 'Public' };
    await userEvent.click(button);

    await waitFor(() => {
      expect(screen.queryByText('meal_form.private_recipe_hint')).not.toBeInTheDocument();
    });
    expect(put).not.toHaveBeenCalled();
  });

  it('puts the hint into a live region that is there before it', async () => {
    renderForm();
    const region = screen.getByRole('dialog').querySelector<HTMLElement>('[aria-live="polite"]');
    expect(region).toBeEmptyDOMElement();

    await planFor('Alex');
    expect(await screen.findByText('meal_form.private_recipe_hint')).toBeInTheDocument();
    expect(region).toContainElement(screen.getByText('meal_form.private_recipe_hint'));
  });

  it.each([
    [400, { errors: { Visibility: ['private'] } }, 'recipe_form.private_product_error'],
    [400, { errors: { Name: ['long'] } }, 'meal_form.private_recipe_limit_error'],
    [400, { errors: { Servings: ['high'] } }, 'meal_form.private_recipe_limit_error'],
    [400, { errors: { Ingredients: ['many'] } }, 'meal_form.private_recipe_limit_error'],
    [
      400,
      { errors: { 'Ingredients[1].Amount': ['high'] } },
      'meal_form.private_recipe_limit_error',
    ],
    [
      400,
      { errors: { 'Ingredients[1].ProductId': ['twice'] } },
      'meal_form.private_recipe_share_error',
    ],
    [
      400,
      { errors: { 'Ingredients[1].Unit': ['unknown'] } },
      'meal_form.private_recipe_unit_error',
    ],
    [
      400,
      { errors: { 'Ingredients[0].Unit': ['unknown'], 'Ingredients[1].Amount': ['high'] } },
      'meal_form.private_recipe_limit_error',
    ],
    [500, { title: 'down' }, 'meal_form.private_recipe_share_error'],
  ])('says why sharing failed with %i %j', async (status, body, message) => {
    server.use(http.put(`${BASE}/api/v1/recipes/r1`, () => HttpResponse.json(body, { status })));
    renderForm();
    await planFor('Alex');
    await userEvent.click(await share());

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByText('meal_form.private_recipe_hint')).toBeInTheDocument();
  });
});
