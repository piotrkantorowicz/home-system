/** Saving again what was eaten when a recorded recipe or product is gone (#1172). */
import { dietPlannerModule } from '@modules/diet-planner';
import { useMeals } from '@modules/diet-planner/api/hooks/useMeals';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { createWrapper } from '../../../../test/utils/queryWrapper';

import { MealOverrideDialog } from './MealOverrideDialog';

import type { MealOverrideDialogProps } from './MealOverrideDialog';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';

const BASE = 'http://localhost:5050';

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

beforeAll(() => {
  initI18n([dietPlannerModule]);
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

function product(id: string, productName: string, hidden = false) {
  return { id: `line-${id}`, productId: id, productName, amount: 50, unit: 'g', hidden };
}

const meal: MealOverrideDialogProps['meal'] = {
  id: 'm1',
  status: 'Modified',
  actualRecipe: { id: 'r1', name: 'Pancakes', image: null, hidden: false, available: true },
  actualProducts: [product('p1', 'Banana'), product('p2', 'Honey')],
};

/** Refuses the save like the API does while `gone` is part of it. */
function refuse(kind: 'recipe' | 'product', gone: string) {
  server.use(
    http.get(`${BASE}/api/v1/recipes`, () => HttpResponse.json({ items: [] })),
    http.get(`${BASE}/api/v1/products`, () => HttpResponse.json({ items: [] })),
    http.patch(`${BASE}/api/v1/meals/m1/override`, async ({ request }) =>
      (await request.text()).includes(`"${gone}"`)
        ? HttpResponse.json(
            { status: 404, code: `diet_planner.${kind}_unavailable`, resourceId: gone },
            { status: 404 },
          )
        : new HttpResponse(null, { status: 204 }),
    ),
  );
}

/** Stands for the page behind the dialog, which shows the meals. */
function MealsPage() {
  const { data } = useMeals();
  return <p>{data ? 'Meals loaded' : 'Loading'}</p>;
}

function open(entry = meal, page?: React.ReactNode) {
  const onClose = vi.fn();
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper>
        <ToastProvider>
          {page}
          <MealOverrideDialog open onClose={onClose} meal={entry} />
        </ToastProvider>
      </HouseholdWrapper>
    </Wrapper>,
  );
  return onClose;
}

describe('MealOverrideDialog with an item that is no longer available', () => {
  it('names the product, and saves once it is removed', async () => {
    const user = userEvent.setup();
    refuse('product', 'p2');
    const onClose = open();

    await user.click(screen.getByRole('button', { name: 'Save override' }));
    expect(await screen.findByText(/“Honey” is no longer available/)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Remove product 2' }));
    await user.click(screen.getByRole('button', { name: 'Save override' }));
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('names the recipe, in Polish too', async () => {
    await i18n.changeLanguage('pl');
    refuse('recipe', 'r1');
    open();

    await userEvent.click(screen.getByRole('button', { name: 'Zapisz zmianę' }));

    expect(await screen.findByText(/Pozycja „Pancakes” nie jest już dostępna/)).toBeInTheDocument();
  });

  it('does not name a recipe the person may not see', async () => {
    refuse('recipe', 'r1');
    open({
      ...meal,
      actualRecipe: {
        id: 'r1',
        name: 'Private recipe',
        image: null,
        hidden: true,
        available: false,
      },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    expect(
      await screen.findByText(/This recipe is no longer available to you/),
    ).toBeInTheDocument();
  });

  it('does not name a recipe that became private and was deleted after the meals were loaded', async () => {
    refuse('recipe', 'r1');
    let hidden = false;
    server.use(
      http.get(`${BASE}/api/v1/meals`, () =>
        HttpResponse.json([{ ...meal, actualRecipe: { ...meal.actualRecipe, hidden } }]),
      ),
    );
    open(meal, <MealsPage />);
    await screen.findByText('Meals loaded');
    hidden = true;

    await userEvent.click(screen.getByRole('button', { name: 'Save override', hidden: true }));

    expect(
      await screen.findByText(/This recipe is no longer available to you/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/“Pancakes” is no longer available/)).not.toBeInTheDocument();
  });

  it('does not name a recipe when the meals cannot be loaded again', async () => {
    refuse('recipe', 'r1');
    let isDown = false;
    server.use(
      http.get(`${BASE}/api/v1/meals`, () =>
        isDown ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([meal]),
      ),
    );
    open(meal, <MealsPage />);
    await screen.findByText('Meals loaded');
    isDown = true;

    await userEvent.click(screen.getByRole('button', { name: 'Save override', hidden: true }));

    expect(
      await screen.findByText(/This recipe is no longer available to you/),
    ).toBeInTheDocument();
  });

  it('names a recipe picked in place of a hidden one', async () => {
    refuse('recipe', 'r2');
    server.use(
      http.get(`${BASE}/api/v1/recipes`, () =>
        HttpResponse.json({ items: [{ id: 'r2', name: 'Omelette' }] }),
      ),
    );
    open({
      ...meal,
      actualRecipe: {
        id: 'r1',
        name: 'Private recipe',
        image: null,
        hidden: true,
        available: false,
      },
    });

    const recipe = screen.getByDisplayValue('Private recipe');
    await userEvent.clear(recipe);
    await userEvent.type(recipe, 'Ome');
    await userEvent.click(await screen.findByRole('option', { name: 'Omelette' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    expect(await screen.findByText(/“Omelette” is no longer available/)).toBeInTheDocument();
  });

  it('names a product that is on two rows', async () => {
    refuse('product', 'p2');
    open({
      ...meal,
      actualProducts: [product('p2', 'Honey'), { ...product('p2', 'Honey'), id: 'line-again' }],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    expect(await screen.findByText(/“Honey” is no longer available/)).toBeInTheDocument();
  });

  it('keeps the rows as they are while saving', async () => {
    const answer = Promise.withResolvers<undefined>();
    server.use(
      http.patch(`${BASE}/api/v1/meals/m1/override`, async () => {
        await answer.promise;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const onClose = open();
    const remove = screen.getByRole('button', { name: 'Remove product 1' });
    expect(remove).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    await vi.waitFor(() => {
      expect(remove).toBeDisabled();
    });
    answer.resolve(undefined);
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('says which row when several products have the same name', async () => {
    refuse('product', 'p2');
    open({
      ...meal,
      actualProducts: [
        product('p1', 'Private product', true),
        product('p2', 'Private product', true),
      ],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    expect(await screen.findByText(/“Product 2” is no longer available/)).toBeInTheDocument();
  });

  it('keeps the general text for any other failure', async () => {
    server.use(
      http.patch(`${BASE}/api/v1/meals/m1/override`, () =>
        HttpResponse.json({ status: 404 }, { status: 404 }),
      ),
    );
    open();

    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));

    expect(await screen.findByText('Failed to save override')).toBeInTheDocument();
  });
});
