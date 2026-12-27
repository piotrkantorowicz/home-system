import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { householdModule } from '../index';

import { AddMemberDialog } from './AddMemberDialog';

import { createWrapper } from '@/test/utils/queryWrapper';

function renderDialog() {
  const Wrapper = createWrapper();
  return render(
    <Wrapper>
      <ToastProvider>
        <AddMemberDialog
          id="home-1"
          canInvite
          fallbackFocus={{ current: null }}
          onClose={vi.fn()}
        />
      </ToastProvider>
    </Wrapper>,
  );
}

beforeEach(() => {
  localStorage.clear();
  initI18n([householdModule]);
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('AddMemberDialog tabs', () => {
  it.each([
    ['en', 'How to add a member', 'By email', 'Managed member'],
    ['pl', 'Sposób dodania domownika', 'Przez e-mail', 'Profil zarządzany'],
  ])('marks the selected tab in %s', async (language, list, invite, managed) => {
    await i18n.changeLanguage(language);
    renderDialog();

    expect(screen.getByRole('tablist', { name: list })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: invite })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: managed })).toHaveAttribute('aria-selected', 'false');

    await userEvent.click(screen.getByRole('tab', { name: managed }));

    expect(screen.getByRole('tab', { name: managed })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: invite })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel', { name: managed })).toBeInTheDocument();
  });

  it('switches the form with the arrow keys and moves focus along', async () => {
    renderDialog();
    screen.getByRole('tab', { name: 'By email' }).focus();

    await userEvent.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'Managed member' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Display name' })).toBeInTheDocument();
  });
});
