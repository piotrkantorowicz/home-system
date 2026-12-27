import { initI18n } from '@shared/lib/i18n';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppShell } from './AppShell';

// The shell's parts need sign-in, the household and the registry; only the frame is under test.
vi.mock('react-oidc-context', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@modules/notifications/api/hooks/useNotificationStream', () => ({
  useNotificationStream: vi.fn(),
}));
vi.mock('@shared/hooks/usePreferences', () => ({ usePreferenceEffects: vi.fn() }));
vi.mock('./Sidebar', () => ({ Sidebar: () => <button type="button">Sidebar</button> }));
vi.mock('./Header', () => ({ Header: () => null }));
vi.mock('./BottomTabBar', () => ({ BottomTabBar: () => null }));
vi.mock('./CommandPalette', () => ({ CommandPalette: () => null }));

function renderShell() {
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <AppShell /> }])} />);
}

describe('AppShell skip link', () => {
  beforeAll(() => {
    initI18n([]);
  });

  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  it('is the first stop of the Tab key and moves focus to the main content', async () => {
    const user = userEvent.setup();
    renderShell();

    await user.tab();
    const link = screen.getByRole('link', { name: 'Skip to content' });
    expect(link).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('says that the app is offline, and stops when the connection is back', () => {
    renderShell();
    const goes = (online: boolean) => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
      act(() => {
        window.dispatchEvent(new Event(online ? 'online' : 'offline'));
      });
    };
    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();

    goes(false);
    expect(screen.getByRole('status')).toHaveTextContent(/You are offline/);

    goes(true);
    expect(screen.queryByText(/You are offline/)).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('is named in Polish', async () => {
    await act(() => i18n.changeLanguage('pl'));
    renderShell();

    expect(screen.getByRole('link', { name: 'Przejdź do treści' })).toBeInTheDocument();
  });
});
