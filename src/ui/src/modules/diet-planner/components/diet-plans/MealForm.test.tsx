import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';

import { createWrapper } from '../../../../test/utils/queryWrapper';

import { MealForm } from './MealForm';

import type { MealAssignee } from './MealForm';

import { server } from '@/test/mocks/server';
import { HouseholdWrapper } from '@/test/utils/householdWrapper';

const BASE = 'http://localhost:5050';

// Not implemented in jsdom.
Element.prototype.scrollIntoView = vi.fn();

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

const family: MealAssignee[] = [
  { value: '', name: 'Me' },
  { value: 'kid-1', name: 'Kid' },
];

function renderForm(props: {
  assignees?: MealAssignee[];
  mode?: 'create' | 'edit';
  initialDate?: string;
}) {
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <HouseholdWrapper>
        <MemoryRouter>
          <MealForm
            open
            onClose={vi.fn()}
            onSubmit={vi.fn().mockResolvedValue(true)}
            mode="create"
            {...props}
          />
        </MemoryRouter>
      </HouseholdWrapper>
    </Wrapper>,
  );
}

describe('MealForm — assign to', () => {
  it('loads the slots of the person the meal is assigned to', async () => {
    const schedulePersons: (string | null)[] = [];
    server.use(
      http.get(`${BASE}/api/v1/meal-schedule`, ({ request }) => {
        schedulePersons.push(new URL(request.url).searchParams.get('personId'));
        return HttpResponse.json({ id: 's', slots: [] });
      }),
    );
    renderForm({ assignees: family });

    const picker = screen.getByRole('combobox', { name: 'meal_form.person_label' });
    expect(picker).toHaveValue('');
    await userEvent.selectOptions(picker, 'kid-1');

    await waitFor(() => {
      expect(schedulePersons).toEqual([null, 'kid-1']);
    });
  });

  it('shows no picker when the caller can only plan for themselves', () => {
    renderForm({ assignees: [{ value: '', name: 'Me' }] });

    expect(
      screen.queryByRole('combobox', { name: 'meal_form.person_label' }),
    ).not.toBeInTheDocument();
  });

  it('shows no picker when editing', () => {
    renderForm({ assignees: family, mode: 'edit' });

    expect(
      screen.queryByRole('combobox', { name: 'meal_form.person_label' }),
    ).not.toBeInTheDocument();
  });
});

describe('MealForm — recipe and servings', () => {
  const values = {
    recipeId: 'r1',
    recipeName: 'Oatmeal',
    servings: 1,
    notes: '',
    mealSlotId: 'slot-1',
    date: '2026-01-15',
  };

  beforeEach(() => {
    server.use(
      http.get(`${BASE}/api/v1/meal-schedule`, () =>
        HttpResponse.json({
          id: 's',
          slots: [{ id: 'slot-1', name: 'Lunch', defaultTime: '13:00:00', sortOrder: 0 }],
        }),
      ),
      http.get(`${BASE}/api/v1/recipes`, ({ request }) => {
        const search = new URL(request.url).searchParams.get('Search') ?? '';
        return HttpResponse.json({
          items: [
            { id: 'r1', name: 'Oatmeal' },
            { id: 'r2', name: 'Omelette', nutritionPerServing: { calories: 320 } },
          ].filter((r) => r.name.toLowerCase().includes(search.toLowerCase())),
        });
      }),
    );
  });

  function renderMeal(initialValues = values) {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onClose = vi.fn();
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <HouseholdWrapper>
          <MemoryRouter>
            <MealForm
              open
              mode="create"
              onClose={onClose}
              onSubmit={onSubmit}
              initialValues={initialValues}
            />
          </MemoryRouter>
        </HouseholdWrapper>
      </Wrapper>,
    );
    return { onSubmit, onClose };
  }

  const servings = () => screen.getByLabelText('meal_form.servings_label');
  const recipe = () => screen.getByRole('combobox', { name: 'meal_form.recipe_label' });
  const save = () => screen.getByRole('button', { name: 'meal_form.add_btn' });

  it('takes a decimal while typing', async () => {
    const { onSubmit } = renderMeal();

    await userEvent.clear(servings());
    expect(servings()).toHaveValue(null);
    await userEvent.type(servings(), '0.5');
    await userEvent.click(save());

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ servings: 0.5 }));
  });

  it.each(['0.4', '51', ''])('refuses %j servings with a message at the field', async (typed) => {
    const { onSubmit } = renderMeal();

    await userEvent.clear(servings());
    if (typed) await userEvent.type(servings(), typed);
    await userEvent.click(save());

    expect(screen.getByRole('alert')).toHaveTextContent('meal_form.servings_range');
    expect(servings()).toHaveAttribute('aria-invalid', 'true');
    expect(servings()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('offers recipes on focus and picks one with the keyboard', async () => {
    const { onSubmit } = renderMeal({ ...values, recipeId: '', recipeName: '' });

    await userEvent.click(recipe());
    await screen.findByRole('option', { name: /^Omelette 320/ });
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(recipe()).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { name: /^Omelette 320/ }).id,
    );
    await userEvent.keyboard('{Enter}');

    expect(recipe()).toHaveValue('Omelette');
    expect(recipe()).toHaveAttribute('aria-expanded', 'false');
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.click(save());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ recipeId: 'r2' }));
  });

  it('offers the other recipes when one is already picked', async () => {
    renderMeal();

    await userEvent.click(recipe());

    const option = await screen.findByRole('option', { name: /^Omelette 320/ });
    expect(within(option).getByTestId('recipe-image')).toBeInTheDocument();
  });

  it('replaces a picked name when the person types', async () => {
    renderMeal();

    await userEvent.click(recipe());
    await userEvent.keyboard('ome');

    expect(recipe()).toHaveValue('ome');
    expect(await screen.findByRole('option', { name: /^Omelette 320/ })).toBeInTheDocument();
  });

  it('keeps the list open when the mouse is pressed beside the options', async () => {
    renderMeal();
    await userEvent.click(recipe());

    // The scrollbar belongs to the list element itself.
    await userEvent.click(await screen.findByRole('listbox'));

    expect(recipe()).toHaveFocus();
    expect(recipe()).toHaveAttribute('aria-expanded', 'true');
  });

  it('says when no recipe matches', async () => {
    renderMeal({ ...values, recipeId: '', recipeName: '' });

    await userEvent.type(recipe(), 'zzz');

    expect(await screen.findByText('meal_form.no_recipes')).toBeInTheDocument();
  });

  it('says when the recipes could not be loaded', async () => {
    server.use(
      http.get(`${BASE}/api/v1/recipes`, () =>
        HttpResponse.json({ title: 'down' }, { status: 500 }),
      ),
    );
    renderMeal({ ...values, recipeId: '', recipeName: '' });

    await userEvent.click(recipe());

    expect(await screen.findByText('common.load_error.server')).toBeInTheDocument();
  });

  it('closes the list on the first Escape and the dialog on the second', async () => {
    const { onClose } = renderMeal();
    await userEvent.click(recipe());

    await userEvent.keyboard('{Escape}');
    expect(recipe()).toHaveAttribute('aria-expanded', 'false');
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('MealForm — date', () => {
  it('is named by its label and the chosen day', () => {
    renderForm({ initialDate: '2026-12-27' });
    expect(
      screen.getByRole('button', { name: 'meal_form.date_label 27 Dec 2026' }),
    ).toBeInTheDocument();
  });
});
