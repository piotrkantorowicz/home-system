import { initI18n } from '@shared/lib/i18n';
import { registerModule } from '@shared/lib/module-registry';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { House } from 'lucide-react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { CommandPalette } from './CommandPalette';

vi.mock('@shared/auth/useUserRoles', () => ({ useUserRoles: () => [] }));

function Path() {
  return <p data-testid="path">{useLocation().pathname}</p>;
}

async function openPalette() {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <button type="button">Before</button>
      <CommandPalette />
      <Path />
    </MemoryRouter>,
  );
  screen.getByRole('button', { name: 'Before' }).focus();
  await user.keyboard('{Control>}k{/Control}');
  return user;
}

const selected = () => screen.getByRole('option', { selected: true });

describe('CommandPalette keyboard', () => {
  beforeAll(() => {
    registerModule({
      name: 'kitchen',
      translationKey: 'common.admin',
      basePath: '/kitchen',
      icon: House,
      routes: [],
      localeNamespaces: [],
      i18nResources: { en: {}, pl: {} },
      navItems: [
        { name: 'One', href: '/kitchen/one', icon: House, translationKey: 'common.products' },
        { name: 'Two', href: '/kitchen/two', icon: House, translationKey: 'common.recipes' },
        {
          name: 'Three',
          href: '/kitchen/three',
          icon: House,
          translationKey: 'common.notifications',
        },
      ],
    });
    initI18n([]);
  });

  it('is a combobox that points at its highlighted option', async () => {
    await openPalette();
    const input = screen.getByRole('combobox', { name: 'Search everything' });
    const list = screen.getByRole('listbox', { name: 'Search everything' });

    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', list.id);
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    expect(input).toHaveAttribute('aria-activedescendant', selected().id);
    expect(selected()).toHaveTextContent('Products');
    expect(screen.getAllByRole('option', { selected: false })).toHaveLength(2);
  });

  it('moves the highlight with the arrow keys, wrapping at both ends', async () => {
    const user = await openPalette();
    const input = screen.getByRole('combobox');

    await user.keyboard('{ArrowDown}');
    expect(selected()).toHaveTextContent('Recipes');
    expect(input).toHaveAttribute('aria-activedescendant', selected().id);
    expect(input).toHaveFocus();

    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(selected()).toHaveTextContent('Products');

    await user.keyboard('{ArrowUp}');
    expect(selected()).toHaveTextContent('Notifications');
  });

  it('closes with Escape and gives focus back', async () => {
    const user = await openPalette();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the highlighted destination with Enter', async () => {
    const user = await openPalette();

    await user.keyboard('{ArrowDown}{Enter}');

    expect(screen.getByTestId('path')).toHaveTextContent('/kitchen/two');
  });

  it('highlights the first result again after the query changes', async () => {
    const user = await openPalette();
    await user.keyboard('{ArrowDown}{ArrowDown}');

    await user.keyboard('r');

    expect(selected()).toHaveTextContent('Products');
  });

  it('says that nothing matches, without a highlighted option', async () => {
    const user = await openPalette();

    await user.keyboard('zzz');

    expect(screen.getByText('No matches')).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox')).not.toHaveAttribute('aria-activedescendant');
  });

  it('leaves the arrow keys to an input method that is composing', async () => {
    await openPalette();
    const input = screen.getByRole('combobox');

    const down = fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
    const up = fireEvent.keyDown(input, { key: 'ArrowUp', isComposing: true });

    expect(selected()).toHaveTextContent('Products');
    // Not cancelled, so the input method still gets them.
    expect([down, up]).toEqual([true, true]);
  });

  it('starts with an empty query after a destination was opened', async () => {
    const user = await openPalette();
    await user.keyboard('Reci{Enter}');

    await user.keyboard('{Control>}k{/Control}');

    expect(screen.getByRole('combobox')).toHaveValue('');
  });
});
