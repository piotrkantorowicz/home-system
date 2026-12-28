import { dietPlannerModule } from '@modules/diet-planner';
import { CommandPalette } from '@shared/components/layout/CommandPalette';
import { HouseholdRoleContext } from '@shared/context/HouseholdRoleContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { registerModule } from '@shared/lib/module-registry';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@shared/auth/useUserRoles', () => ({ useUserRoles: () => [] }));

function Where() {
  const { pathname, hash } = useLocation();
  return <p data-testid="where">{`${pathname}${hash}`}</p>;
}

async function search(words: string, householdRole: string | null = 'Adult') {
  const user = userEvent.setup();
  render(
    <HouseholdRoleContext value={householdRole}>
      <MemoryRouter>
        <CommandPalette />
        <Where />
      </MemoryRouter>
    </HouseholdRoleContext>,
  );
  await user.keyboard('{Control>}k{/Control}');
  await user.type(screen.getByRole('combobox'), words);
  return user;
}

describe('searching for a tab of Diet settings', () => {
  beforeAll(() => {
    registerModule(dietPlannerModule);
    initI18n([dietPlannerModule]);
  });

  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it.each(['Goals', 'goal', 'Profile', 'Meal times', 'Water', 'Reminders'])(
    'finds the page by "%s", under its own name',
    async (words) => {
      await search(words);

      expect(screen.getByRole('option', { name: /^Diet settings/ })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /^Goals/ })).not.toBeInTheDocument();
    },
  );

  it.each(['Cele', 'Profil', 'Pory posiłków', 'Woda', 'Przypomnienia'])(
    'finds the page in Polish by "%s", under its own name',
    async (words) => {
      await i18n.changeLanguage('pl');
      await search(words);

      expect(screen.getByRole('option', { name: /^Ustawienia diety/ })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /^Cele/ })).not.toBeInTheDocument();
    },
  );

  it('finds only the page whose tab matches', async () => {
    await search('Goals');

    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it.each([
    ['en', 'Profile', 'profile'],
    ['en', 'Goals', 'goals'],
    ['en', 'Meal times', 'meal-times'],
    ['en', 'Water', 'water'],
    ['en', 'Reminders', 'reminders'],
    ['pl', 'Profil', 'profile'],
    ['pl', 'Cele', 'goals'],
    ['pl', 'Pory posiłków', 'meal-times'],
    ['pl', 'Woda', 'water'],
    ['pl', 'Przypomnienia', 'reminders'],
  ])('opens the tab that matched (%s, "%s")', async (language, words, tab) => {
    await i18n.changeLanguage(language);
    const user = await search(words);

    await user.click(screen.getByRole('option', { name: /^(Diet settings|Ustawienia diety)/ }));

    expect(screen.getByTestId('where')).toHaveTextContent(`/diet-planner/profile#${tab}`);
  });

  it.each([
    ['en', 'Diet settings'],
    ['pl', 'Ustawienia diety'],
  ])('opens the tab of the menu for the name of the page (%s)', async (language, name) => {
    await i18n.changeLanguage(language);
    const user = await search(name);
    const menuItem = dietPlannerModule.navItems.find((n) => n.name === 'Diet settings');

    await user.keyboard('{Enter}');

    expect(menuItem?.href).toBeDefined();
    expect(screen.getByTestId('where').textContent).toBe(menuItem?.href);
  });

  it.each([
    ['en', 'Meal times'],
    ['pl', 'Pory posiłków'],
  ])(
    'does not find the page for a guest by a tab that guests lack (%s)',
    async (language, words) => {
      await i18n.changeLanguage(language);
      await search(words, 'Guest');

      expect(screen.queryByRole('option')).not.toBeInTheDocument();
    },
  );

  it.each([
    ['the name of the page before a tab', 'e', 'goals'],
    ['the first of two tabs, before the name of the module', 'er', 'water'],
  ])('goes by %s', async (_, words, tab) => {
    const user = await search(words);

    await user.click(screen.getByRole('option', { name: /^Diet settings/ }));

    expect(screen.getByTestId('where')).toHaveTextContent(`/diet-planner/profile#${tab}`);
  });

  it('finds the other tabs for a guest', async () => {
    await search('Reminders', 'Guest');

    expect(screen.getByRole('option', { name: /^Diet settings/ })).toBeInTheDocument();
  });

  it.each(['Owner', 'Adult', 'Child', null])(
    'finds the page by "Meal times" for the household role %s',
    async (householdRole) => {
      await search('Meal times', householdRole);

      expect(screen.getByRole('option', { name: /^Diet settings/ })).toBeInTheDocument();
    },
  );
});
