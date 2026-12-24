import { HouseholdRoleContext } from '@shared/context/HouseholdRoleContext';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Header } from './Header';

import type * as Registry from '@shared/lib/module-registry';

const icon = () => <svg />;
const modules = [
  {
    name: 'diet-planner',
    basePath: '/diet-planner',
    translationKey: 'common.diet_planner',
    icon,
    navItems: [],
  },
  {
    name: 'budget',
    basePath: '/budget',
    translationKey: 'budget_nav',
    icon,
    householdRoles: ['Owner', 'Adult', 'Child'],
    navItems: [],
  },
];

vi.mock('@shared/lib/module-registry', async (orig) => {
  const actual = await orig<typeof Registry>();
  return { ...actual, getModules: () => modules };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { profile: { name: 'Kamil Malinowski' } } }),
}));

vi.mock('@modules/notifications/components/NotificationsPanel', () => ({
  NotificationsPanel: () => null,
}));

vi.mock('@shared/assistant/AssistantButton', () => ({ AssistantButton: () => null }));

function renderHeader(pathname: string, householdRole: string | null = null) {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <HouseholdRoleContext value={householdRole}>
        <Header />
      </HouseholdRoleContext>
    </MemoryRouter>,
  );
}

describe('Header', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('shows the current module name on the switcher', () => {
    renderHeader('/budget/expenses');

    const trigger = screen.getByRole('button', { name: 'common.switch_module: budget_nav' });
    expect(trigger).toHaveTextContent('budget_nav');
    expect(trigger).not.toHaveTextContent('HomeSystem');
  });

  it('shows the last visited module on a page outside every module', () => {
    window.localStorage.setItem('home-system-last-module', 'budget');

    renderHeader('/settings/app', 'Owner');

    expect(screen.getByRole('button', { name: /common.switch_module/ })).toHaveTextContent(
      'budget_nav',
    );
  });

  it('names the module of its own route while the household role is unknown', () => {
    renderHeader('/budget/expenses');

    expect(screen.getByRole('button', { name: /common.switch_module/ })).toHaveTextContent(
      'budget_nav',
    );
  });

  it('opens the module menu', async () => {
    renderHeader('/diet-planner', 'Owner');

    await userEvent.click(screen.getByRole('button', { name: /common.switch_module/ }));

    expect(screen.getByRole('menuitem', { name: /budget_nav/ })).toBeInTheDocument();
  });
});
