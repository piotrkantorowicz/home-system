import { getSectionGroups } from '@shared/components/layout/navModel';
import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { dietPlannerModule } from '../index';

import { WritersOnly } from './WritersOnly';

import { HouseholdWrapper } from '@/test/utils/householdWrapper';

function renderAs(myRole: string) {
  return render(
    <HouseholdWrapper myRole={myRole}>
      <MemoryRouter>
        <Routes>
          <Route element={<WritersOnly />}>
            <Route index element={<p>the form</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </HouseholdWrapper>,
  );
}

beforeEach(() => {
  initI18n([dietPlannerModule]);
});

afterEach(async () => {
  await i18next.changeLanguage('en');
});

it.each(['Owner', 'Adult', 'Child'])('shows the page to %s members', (role) => {
  renderAs(role);
  expect(screen.getByText('the form')).toBeInTheDocument();
});

it.each([
  ['en', 'You do not have permission to do this.', 'Back to Today'],
  ['pl', 'Nie masz do tego uprawnień.', 'Wróć do strony Dziś'],
])('tells a guest that the permission is missing, in %s', async (language, title, back) => {
  await i18next.changeLanguage(language);
  renderAs('Guest');
  expect(screen.queryByText('the form')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: back })).toHaveAttribute('href', '/diet-planner');
});

it('guards every page that only adds something', () => {
  const guarded = dietPlannerModule.routes.flatMap((route) => route.children ?? []);
  expect(guarded.map((route) => route.path)).toEqual(['products/new', 'recipes/new', 'import']);
});

it.each([
  ['Child', true],
  ['Guest', false],
])('lists the import in the menu of a %s: %s', (role, listed) => {
  const items = getSectionGroups(i18next.t, dietPlannerModule, role).flatMap(
    (group) => group.items,
  );
  expect(items.some((item) => item.href === '/diet-planner/import')).toBe(listed);
  expect(items.some((item) => item.href === '/diet-planner/recipes')).toBe(true);
});
