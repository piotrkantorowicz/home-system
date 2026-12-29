/** #997: the week view shows that a meal has a note. */
import { render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import en from '../../locales/en.json';
import pl from '../../locales/pl.json';

import { WeekGrid } from './WeekGrid';

import type { MealEntryDto } from '@modules/diet-planner/api/hooks/useMeals';

import { createPhotoWrapper } from '@/test/utils/recipePhotos';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { sub: 'user-1' } } }),
}));

const today = new Date();
const date = `${String(today.getFullYear())}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

const meal = (over: Partial<MealEntryDto>): MealEntryDto =>
  ({
    id: 'm1',
    date,
    mealSlotId: 's1',
    mealSlotName: 'Breakfast',
    mealSlotDefaultTime: '08:00:00',
    mealSlotSortOrder: 0,
    mealTime: null,
    recipeName: 'Oatmeal',
    notes: 'Less salt',
    status: 'Planned',
    actualRecipe: null,
    actualProducts: [],
    calories: 400,
    ...over,
  }) as MealEntryDto;

async function renderGrid(lang: string, entry: MealEntryDto, access = true) {
  const i18n = createInstance({
    lng: lang,
    resources: { en: { translation: en }, pl: { translation: pl } },
    interpolation: { escapeValue: false },
  });
  await i18n.init();
  render(
    <I18nextProvider i18n={i18n}>
      <WeekGrid
        weekDays={[today]}
        slots={[{ id: 's1', name: 'Breakfast', sortOrder: 0 }]}
        meals={[entry]}
        calorieTarget={null}
        loading={false}
        bulkPending={false}
        onAddMeal={vi.fn()}
        onEditMeal={vi.fn()}
        onCompleteMeal={vi.fn()}
        onResetMeal={vi.fn()}
        onOverrideMeal={vi.fn()}
        onDeleteMeal={vi.fn()}
        onCopyMeal={vi.fn()}
        onMoveMeal={vi.fn()}
        onBulkComplete={vi.fn()}
        canPlan={access}
        canLog={access}
      />
    </I18nextProvider>,
    { wrapper: createPhotoWrapper() },
  );
}

const replaced = {
  status: 'Modified',
  actualRecipe: { id: 'r2', name: 'Soup', image: null, hidden: false, available: true },
};

describe('WeekGrid note sign', () => {
  it.each([
    ['en', 'Has a note'],
    ['pl', 'Ma notatkę'],
  ])('is part of the name of the meal in %s', async (lang, label) => {
    await renderGrid(lang, meal({}));

    expect(screen.getByRole('button', { name: new RegExp(`Oatmeal.*${label}`) })).toBeVisible();
  });

  it('stays on a meal that was replaced', async () => {
    await renderGrid('en', meal(replaced));

    expect(screen.getByRole('button', { name: /Soup.*Has a note/ })).toBeInTheDocument();
  });

  it('shows to a member who can only read the plan', async () => {
    await renderGrid('en', meal({}), false);

    expect(screen.getByText('Has a note')).toBeInTheDocument();
  });

  it.each([null, '', '   '])('is absent for the note "%s"', async (notes) => {
    await renderGrid('en', meal({ notes }));

    expect(screen.queryByText('Has a note')).not.toBeInTheDocument();
  });
});
