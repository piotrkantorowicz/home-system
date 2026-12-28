import { currentPreferences, __resetPreferences } from '@shared/hooks/usePreferences';
import { applyLanguage, initI18n } from '@shared/lib/i18n';
import { readSyncState, SYNC_STORAGE_KEY, writeSyncState } from '@shared/lib/preferenceSync';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { householdModule } from '../index';

import { PreferencesNotice } from './PreferencesNotice';

beforeAll(() => {
  initI18n([householdModule]);
});

beforeEach(() => {
  applyLanguage('en');
  localStorage.clear();
  __resetPreferences();
  writeSyncState({
    owner: 'alice',
    adopted: true,
    unsaved: [],
    differences: [{ field: 'weightUnit', device: 'lb', account: 'kg' }],
    failed: false,
  });
});

describe('PreferencesNotice', () => {
  it('lists what the account replaced', () => {
    render(<PreferencesNotice />);

    expect(screen.getByRole('region', { name: /follow your account/ })).toBeInTheDocument();
    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Weight: lb on this device, kg in your account',
    );
  });

  it('is put into a region that was there before, so that a screen reader reads it out', () => {
    writeSyncState({ owner: 'alice', adopted: true, unsaved: [], differences: [], failed: false });
    const { container } = render(<PreferencesNotice />);
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toBeEmptyDOMElement();

    act(() => {
      writeSyncState({
        owner: 'alice',
        adopted: true,
        unsaved: [],
        differences: [{ field: 'weightUnit', device: 'lb', account: 'kg' }],
        failed: false,
      });
    });

    expect(live).toContainElement(screen.getByRole('region'));
    expect(document.body).toHaveFocus();
  });

  it('takes the settings of the device and marks them to be saved', async () => {
    render(<PreferencesNotice />);

    await userEvent.click(screen.getByRole('button', { name: "Use this device's settings" }));

    expect(currentPreferences().weightUnit).toBe('lb');
    expect(readSyncState()).toMatchObject({ unsaved: ['weightUnit'], differences: [] });
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('goes for good when the account settings are kept', async () => {
    const { unmount } = render(<PreferencesNotice />);

    await userEvent.click(screen.getByRole('button', { name: "Keep the account's settings" }));
    unmount();
    render(<PreferencesNotice />);

    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(currentPreferences().weightUnit).toBe('kg');
    expect(localStorage.getItem(SYNC_STORAGE_KEY)).toContain('"unsaved":[]');
  });
});
