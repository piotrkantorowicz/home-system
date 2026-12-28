import { dietPlannerModule } from '@modules/diet-planner';
import { CommandPalette } from '@shared/components/layout/CommandPalette';
import i18n, { initI18n } from '@shared/lib/i18n';
import { registerModule } from '@shared/lib/module-registry';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@shared/auth/useUserRoles', () => ({ useUserRoles: () => [] }));

async function search(words: string) {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <CommandPalette />
    </MemoryRouter>,
  );
  await user.keyboard('{Control>}k{/Control}');
  await user.type(screen.getByRole('combobox'), words);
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
});
