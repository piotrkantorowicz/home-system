import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { DayMealList, type DayMealListProps } from './DayMealList';

import type { MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';

import { createPhotoWrapper, recipeImage, serveRecipePhotos } from '@/test/utils/recipePhotos';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'user-1' } } }),
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { name?: string }) => (opts?.name ? `${key}|${opts.name}` : key),
    i18n: { language: 'en' },
  }),
}));

const slots = [{ id: 's1', name: 'Breakfast', sortOrder: 0, defaultTime: '08:00:00' }];

const meal = (over: Partial<MealEntryDto> = {}): MealEntryDto =>
  ({
    id: 'm1',
    mealSlotId: 's1',
    recipeId: 'r1',
    recipeName: 'Oatmeal',
    recipeAvailable: true,
    actualProducts: [],
    status: 'Planned',
    servings: 1,
    calories: 400,
    protein: 15,
    carbs: 60,
    fat: 8,
    fiber: 6,
    ...over,
  }) as MealEntryDto;

function setup(over: Partial<DayMealListProps> = {}, m = meal()) {
  const handlers = {
    onAddMeal: vi.fn(),
    onEditMeal: vi.fn(),
    onDeleteMeal: vi.fn(),
    onCopyMeal: vi.fn(),
    onMoveMeal: vi.fn(),
    onCompleteMeal: vi.fn(),
    onResetMeal: vi.fn(),
    onOverrideMeal: vi.fn(),
  };
  render(
    <MemoryRouter>
      <DayMealList slots={slots} meals={[m]} {...handlers} {...over} />
    </MemoryRouter>,
    { wrapper: createPhotoWrapper() },
  );
  return handlers;
}

describe('DayMealList meal row', () => {
  it('has one completion toggle that completes a planned meal', async () => {
    const h = setup();
    await userEvent.click(screen.getByRole('button', { name: 'dashboard.meal_mark|Oatmeal' }));
    expect(h.onCompleteMeal).toHaveBeenCalledOnce();
  });

  it('un-completes an eaten meal with the same toggle', async () => {
    const h = setup({}, meal({ status: 'Done' }));
    const toggle = screen.getByRole('button', { name: 'dashboard.meal_unmark|Oatmeal' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(toggle);
    expect(h.onResetMeal).toHaveBeenCalledOnce();
  });

  it('keeps swap, edit and delete in the overflow menu, without hover, and omits reset when planned', async () => {
    const h = setup();
    const trigger = screen.getByRole('button', { name: 'calendar.meal_actions.menu_for|Oatmeal' });
    await userEvent.click(trigger);
    expect(screen.queryByRole('menuitem', { name: 'calendar.meal_actions.reset' })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'calendar.meal_actions.override' }));
    expect(h.onOverrideMeal).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'common.edit' }));
    expect(h.onEditMeal).toHaveBeenCalledOnce();

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitem', { name: 'common.delete' }));
    expect(h.onDeleteMeal).toHaveBeenCalledOnce();
  });

  it('offers reset in the menu once the meal is no longer planned', async () => {
    const h = setup({}, meal({ status: 'Done' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'calendar.meal_actions.menu_for|Oatmeal' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'calendar.meal_actions.reset' }));
    expect(h.onResetMeal).toHaveBeenCalledOnce();
  });

  it('returns focus to the menu trigger after Escape', async () => {
    setup();
    const trigger = screen.getByRole('button', { name: 'calendar.meal_actions.menu_for|Oatmeal' });
    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
  });

  it('hides logging and planning controls for read-only viewers', () => {
    setup({ canLog: false, canPlan: false });
    expect(screen.queryByRole('button', { name: /meal_mark/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /menu_for/ })).toBeNull();
  });
});

describe('DayMealList meal time', () => {
  it("shows a meal's own time when it differs from the slot time", () => {
    setup({}, meal({ mealTime: '09:30:00' }));
    expect(screen.getByText(/09:30/)).toBeInTheDocument();
  });

  it('does not repeat a time equal to the slot time', () => {
    setup({}, meal({ mealTime: '08:00:00' }));
    expect(screen.getAllByText(/08:00/)).toHaveLength(1);
  });
});

describe('DayMealList meal photo', () => {
  it('shows the photo of the planned recipe without announcing it', async () => {
    const requested = serveRecipePhotos();
    setup({}, meal({ recipeId: 'planned', recipeImage }));
    // Decorative: the recipe's name is next to it.
    expect(await screen.findByRole('presentation', { hidden: true })).toHaveAttribute('alt', '');
    expect(requested).toEqual(['planned']);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('links to a recipe, but not to a private one of another person', () => {
    const name = 'calendar.private_recipe';
    setup({
      meals: [
        meal(),
        meal({ id: 'm2', recipeName: name, recipeHidden: true, recipeAvailable: false }),
        meal({
          id: 'm3',
          status: 'Modified',
          actualRecipe: { id: 'eaten', name, image: null, hidden: true, available: false },
        }),
      ],
    });
    expect(screen.getAllByText(name)).toHaveLength(2);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Oatmeal']);
  });

  // Deleted, or shared by somebody who has left: the name stays, the page does not.
  it('names a recipe that can no longer be opened, without a link', () => {
    const eaten = { id: 'eaten', image: null, hidden: false };
    setup({
      meals: [
        meal({ recipeName: 'Gone', recipeAvailable: false }),
        meal({
          id: 'm2',
          status: 'Modified',
          actualRecipe: { ...eaten, name: 'Gone too', available: false },
        }),
        meal({
          id: 'm3',
          recipeAvailable: false,
          status: 'Modified',
          actualRecipe: { ...eaten, name: 'Soup', available: true },
        }),
      ],
    });

    expect(screen.getByText('Gone')).toBeInTheDocument();
    expect(screen.getByText('Gone too')).toBeInTheDocument();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Soup']);
  });

  it('shows the photo of the recipe actually eaten', async () => {
    const requested = serveRecipePhotos();
    setup(
      {},
      meal({
        recipeId: 'planned',
        recipeImage,
        status: 'Modified',
        actualRecipe: {
          id: 'eaten',
          name: 'Soup',
          image: recipeImage,
          hidden: false,
          available: true,
        },
      }),
    );
    expect(await screen.findByRole('presentation', { hidden: true })).toBeInTheDocument();
    expect(requested).toEqual(['eaten']);
  });

  it('shows no photo, not the planned one, when the recipe eaten has none to show', async () => {
    const requested = serveRecipePhotos();
    const hidden = meal({
      recipeId: 'planned',
      recipeImage,
      status: 'Modified',
      actualRecipe: { id: 'eaten', name: 'Soup', image: null, hidden: false, available: true },
    });
    setup({ meals: [hidden, meal({ id: 'm2', recipeId: 'other', recipeImage })] });
    expect(await screen.findAllByRole('presentation', { hidden: true })).toHaveLength(1);
    expect(requested).toEqual(['other']);
  });

  it('shows no photo of the planned recipe when only products were eaten', async () => {
    const requested = serveRecipePhotos();
    const productsOnly = meal({
      recipeId: 'planned',
      recipeImage,
      status: 'Modified',
      actualRecipe: null,
      actualProducts: [
        {
          id: 'line',
          productId: 'p1',
          productName: 'Banana',
          amount: 2,
          unit: 'piece',
          hidden: false,
        },
      ],
    });
    setup({ meals: [productsOnly, meal({ id: 'm2', recipeId: 'other', recipeImage })] });
    expect(await screen.findAllByRole('presentation', { hidden: true })).toHaveLength(1);
    expect(requested).toEqual(['other']);
  });
});
