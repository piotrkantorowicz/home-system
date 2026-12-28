import { __resetPreferences } from '@shared/hooks/usePreferences';
import { writeSyncState } from '@shared/lib/preferenceSync';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import Preferences from './Preferences';

const setTheme = vi.fn();
const changeLanguage = vi.fn();
const signoutRedirect = vi.fn();
let household: { id: string } | null;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage },
  }),
}));
vi.mock('@modules/household', () => ({
  useHousehold: () => ({ household }),
}));
vi.mock('@modules/notifications', () => ({
  ChannelPreferencesSection: () => <div>channel-section</div>,
}));
vi.mock('@shared/context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'system', resolvedTheme: 'light', setTheme }),
}));
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({
    user: {
      profile: { name: 'Kamil M', email: 'k@example.com', iss: 'https://login.example.com' },
    },
    signoutRedirect,
  }),
}));

function renderPage() {
  return render(
    <MemoryRouter>
      <Preferences />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  household = { id: 'home-1' };
  __resetPreferences();
  setTheme.mockClear();
  changeLanguage.mockClear();
});

describe('Preferences', () => {
  it('sets the theme when a preview tile is clicked', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /preferences\.theme_dark/i }));
    expect(setTheme).toHaveBeenCalledWith('dark');
  });

  it('says which theme is selected', () => {
    renderPage();
    const themes = within(screen.getByRole('group', { name: 'preferences.theme' }));
    expect(themes.getByRole('button', { pressed: true })).toHaveTextContent(
      'preferences.theme_system',
    );
    expect(themes.getAllByRole('button', { pressed: false })).toHaveLength(2);
  });

  it('changes the language through the segmented control', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: 'Polski' }));
    expect(changeLanguage).toHaveBeenCalledWith('pl');
  });

  it('saves the language on screen when it is picked', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(changeLanguage).toHaveBeenCalledWith('en');
  });

  it('switches the palette with a radio and persists it', async () => {
    renderPage();
    const lime = screen.getByRole('radio', { name: 'preferences.palette_lime' });
    const ocean = screen.getByRole('radio', { name: 'preferences.palette_ocean' });
    expect(lime).toBeChecked();

    await userEvent.click(ocean);

    expect(ocean).toBeChecked();
    expect(window.localStorage.getItem('home-system-prefs')).toContain('"palette":"ocean"');
  });

  it('moves between palettes with the arrow keys', async () => {
    renderPage();
    screen.getByRole('radio', { name: 'preferences.palette_lime' }).focus();

    await userEvent.keyboard('{ArrowRight}');

    expect(screen.getByRole('radio', { name: 'preferences.palette_lilac' })).toBeChecked();
  });

  it('persists a unit change to localStorage', async () => {
    renderPage();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'preferences.weight' }),
      'lb',
    );
    const raw = window.localStorage.getItem('home-system-prefs');
    expect(raw).toContain('"weightUnit":"lb"');
  });

  it('is headed by the name it has in the menu', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('common.shell.settings');
  });

  it('hosts the notification channels and links back to diet settings', () => {
    renderPage();
    expect(screen.getByText('channel-section')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /common\.diet_settings/ })).toHaveAttribute(
      'href',
      '/diet-planner/profile',
    );
  });

  it('offers no diet settings to a person without a home', () => {
    household = null;
    renderPage();
    expect(screen.getByText('channel-section')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /common\.diet_settings/ })).not.toBeInTheDocument();
  });

  it('shows a live example in the chosen units and no delete action', async () => {
    renderPage();
    expect(screen.getByText(/2.150 kcal · 72\.5 kg · 250 ml/)).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'preferences.weight' }),
      'lb',
    );
    expect(screen.getByText(/159\.8 lb/)).toBeInTheDocument();
    expect(screen.getByText('preferences.delete_unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('shows the account without the address of the sign-in server', () => {
    renderPage();
    expect(screen.getByText('k@example.com')).toBeInTheDocument();
    expect(screen.queryByText('https://login.example.com')).not.toBeInTheDocument();
  });

  it('signs out through the account row', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /preferences\.sign_out/ }));
    expect(signoutRedirect).toHaveBeenCalled();
  });

  it('says so when a change could not be saved with the account', () => {
    writeSyncState({
      owner: 'alice',
      adopted: true,
      unsaved: ['theme'],
      differences: [],
      failed: true,
    });

    renderPage();

    expect(screen.getByText('preferences.unsaved')).toBeInTheDocument();
  });
});
