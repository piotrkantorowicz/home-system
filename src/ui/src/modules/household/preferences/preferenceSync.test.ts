import { __resetPreferences, currentPreferences } from '@shared/hooks/usePreferences';
import i18n, { applyLanguage, initI18n } from '@shared/lib/i18n';
import { readSyncState, SYNC_STORAGE_KEY } from '@shared/lib/preferenceSync';
import { applyTheme, chooseTheme, storedTheme } from '@shared/lib/themeStore';
import { waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';

import { fakeAccount } from '../../../test/mocks/preferences';
import { server } from '../../../test/mocks/server';

import { startPreferenceSync } from './preferenceSync';

const signedIn = vi.hoisted(() => ({ sub: 'alice' }));
const userOf = vi.hoisted(() => (sub: string) => ({
  profile: { sub },
  access_token: `token-of-${sub}`,
  expired: false,
}));
const getUser = vi.hoisted(() => vi.fn(() => Promise.resolve(userOf(signedIn.sub))));
const tryRenewToken = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
vi.mock('@shared/auth/userManager', () => ({ userManager: { getUser } }));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: () => getUser().then((user) => user.access_token),
  tryRenewToken,
  redirectToLogin: () => undefined,
}));

const stops: (() => void)[] = [];

function start(subject = 'alice', requestTimeoutMs?: number) {
  signedIn.sub = subject;
  const stop = startPreferenceSync(subject, requestTimeoutMs);
  stops.push(stop);
  return stop;
}

function seedPrefs(prefs: Record<string, unknown>) {
  const raw = JSON.stringify(prefs);
  localStorage.setItem('home-system-prefs', raw);
  window.dispatchEvent(new StorageEvent('storage', { key: 'home-system-prefs' }));
}

function seedState(state: Record<string, unknown>) {
  localStorage.setItem(
    SYNC_STORAGE_KEY,
    JSON.stringify({ owner: 'alice', adopted: true, unsaved: [], differences: [], ...state }),
  );
}

const adopted = () =>
  waitFor(() => {
    expect(readSyncState()?.adopted).toBe(true);
  });
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeAll(() => {
  initI18n([]);
});

beforeEach(() => {
  getUser.mockImplementation(() => Promise.resolve(userOf(signedIn.sub)));
  tryRenewToken.mockResolvedValue(null);
  applyLanguage('en');
  localStorage.clear();
  __resetPreferences();
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

describe('the first meeting of a device and the account', () => {
  it('hands the chosen settings to an empty account and leaves out what nobody chose', async () => {
    const account = fakeAccount();
    applyTheme('dark');
    seedPrefs({ energyUnit: 'kcal', weightUnit: 'lb' });

    start();
    await adopted();

    expect(account.patches).toEqual([{ theme: 'dark', weightUnit: 'lb', fillOnly: true }]);
    expect(readSyncState()?.differences).toEqual([]);
  });

  it('takes the account settings and lists what differed', async () => {
    const account = fakeAccount({ theme: 'light', weightUnit: 'kg', language: 'pl' });
    applyTheme('dark');

    start();
    await adopted();

    expect(storedTheme()).toBe('light');
    expect(i18n.language).toBe('pl');
    expect(account.values.theme).toBe('light');
    expect(readSyncState()?.differences).toEqual([
      { field: 'theme', device: 'dark', account: 'light' },
    ]);
    expect(readSyncState()?.unsaved).toEqual([]);
  });

  it('sends no language that nobody picked', async () => {
    const account = fakeAccount();

    start();
    await adopted();

    expect(account.patches).toEqual([]);
    expect(localStorage.getItem('home-system-lang')).toBeNull();
  });
});

describe('a change made here', () => {
  it('is sent with only the changed field', async () => {
    const account = fakeAccount();
    start();
    await adopted();

    chooseTheme('dark');

    await waitFor(() => {
      expect(account.patches).toEqual([{ theme: 'dark', fillOnly: false }]);
    });
  });

  it('is reported as unsaved when saving it never answers', async () => {
    seedState({ unsaved: ['theme'] });
    applyTheme('dark');
    server.use(
      http.patch('*/api/persons/me/preferences', () =>
        delay('infinite').then(() => new HttpResponse()),
      ),
    );

    start('alice', 100);

    await waitFor(() => {
      expect(readSyncState()?.failed).toBe(true);
    });
  });

  it('counts picking the language that is already on screen', async () => {
    seedState({});

    await i18n.changeLanguage('en');

    expect(readSyncState()?.unsaved).toEqual(['language']);
  });

  it('wins over the account when it is made before the first answer', async () => {
    const account = fakeAccount({ theme: 'light' });
    seedState({ adopted: false, unsaved: ['theme'] });
    applyTheme('dark');

    start();
    await adopted();

    expect(account.values.theme).toBe('dark');
    expect(storedTheme()).toBe('dark');
    expect(readSyncState()?.differences).toEqual([]);
  });

  it('is sent when the page is looked at again', async () => {
    const account = fakeAccount();
    start();
    await adopted();
    account.offline = true;
    chooseTheme('dark');
    await waitFor(() => {
      expect(readSyncState()?.failed).toBe(true);
    });

    account.offline = false;
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      expect(account.values.theme).toBe('dark');
    });
  });

  it('is reported as unsaved while an earlier request never answers', async () => {
    seedState({});
    server.use(
      http.all('*/api/persons/me/preferences', () =>
        delay('infinite').then(() => new HttpResponse()),
      ),
    );
    start('alice', 100);
    await settled();

    chooseTheme('dark');

    expect(readSyncState()?.failed).toBe(false);
    await waitFor(() => {
      expect(readSyncState()?.failed).toBe(true);
    });
  });

  it('counts a picked language and not an applied one', async () => {
    seedState({});
    applyLanguage('pl');
    expect(readSyncState()?.unsaved).toEqual([]);

    await i18n.changeLanguage('en');

    expect(readSyncState()?.unsaved).toEqual(['language']);
  });

  it('is sent after the request that was on its way when it was made', async () => {
    const account = fakeAccount();
    start();
    await adopted();

    chooseTheme('dark');
    await settled();
    account.hold();
    chooseTheme('light');
    await waitFor(() => {
      expect(account.patches).toHaveLength(2);
    });
    chooseTheme('system');
    account.release();

    await waitFor(() => {
      expect(account.values.theme).toBe('system');
    });
    expect(storedTheme()).toBe('system');
  });

  it('stays while offline and is sent when the connection is back', async () => {
    const account = fakeAccount();
    start();
    await adopted();
    account.offline = true;

    chooseTheme('dark');
    await waitFor(() => {
      expect(readSyncState()?.failed).toBe(true);
    });
    expect(storedTheme()).toBe('dark');

    account.offline = false;
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(account.values.theme).toBe('dark');
    });
    await waitFor(() => {
      expect(readSyncState()?.failed).toBe(false);
    });
  });

  it('carries what another tab stored, not what this one remembers', async () => {
    const account = fakeAccount();
    seedState({ unsaved: ['weightUnit'] });
    seedPrefs({ weightUnit: 'lb' });

    start();

    await waitFor(() => {
      expect(account.patches).toEqual([{ weightUnit: 'lb', fillOnly: false }]);
    });
  });

  it('drops only the field that the server refused and sends the others again', async () => {
    const account = fakeAccount({ theme: 'light' });
    account.refuses = 'theme';
    seedState({ unsaved: ['theme', 'weightUnit'] });
    applyTheme('dark');
    seedPrefs({ weightUnit: 'lb' });

    start();

    await waitFor(() => {
      expect(account.values.weightUnit).toBe('lb');
    });
    await waitFor(() => {
      expect(storedTheme()).toBe('light');
    });
    expect(readSyncState()?.unsaved).toEqual([]);
  });

  it('is still sent after the session could not be read once', async () => {
    const account = fakeAccount();
    start();
    await adopted();
    await settled();
    getUser.mockRejectedValueOnce(new Error('storage'));

    chooseTheme('dark');
    await settled();
    chooseTheme('light');

    await waitFor(() => {
      expect(account.values.theme).toBe('light');
    });
  });
});

describe('a server that cannot help', () => {
  it.each([
    ['an API without the endpoint', () => new HttpResponse(null, { status: 404 })],
    ['a request that never answers', () => delay('infinite').then(() => new HttpResponse())],
  ])('changes nothing on the device with %s', async (_, answer) => {
    server.use(http.all('*/api/persons/me/preferences', answer));
    applyTheme('dark');
    seedPrefs({ weightUnit: 'lb' });

    start();
    await settled();

    expect(storedTheme()).toBe('dark');
    expect(currentPreferences().weightUnit).toBe('lb');
    expect(readSyncState()).toMatchObject({ adopted: false, failed: false, differences: [] });
  });
});

describe('another account in the same browser', () => {
  it('gets nothing of the previous one, not even what was never sent', async () => {
    seedState({ unsaved: ['theme', 'weightUnit'] });
    applyTheme('dark');
    applyLanguage('pl');
    seedPrefs({ weightUnit: 'lb', palette: 'ocean' });
    const account = fakeAccount();

    start('bob');
    await settled();

    expect(account.patches).toEqual([]);
    expect(storedTheme()).toBeNull();
    expect(localStorage.getItem('home-system-lang')).toBeNull();
    expect(currentPreferences()).toMatchObject({ weightUnit: 'kg', palette: 'lime' });
    expect(readSyncState()).toMatchObject({ owner: 'bob', unsaved: [] });
  });

  it('is not written to when the token is already somebody else’s', async () => {
    const account = fakeAccount();
    start('alice');
    await adopted();
    await settled();

    signedIn.sub = 'bob';
    chooseTheme('dark');
    await settled();

    expect(account.patches).toEqual([]);
  });
});

describe('requests and the signed-in account', () => {
  it('carry the token of the account they are for', async () => {
    const account = fakeAccount();
    start();
    await adopted();

    chooseTheme('dark');

    await waitFor(() => {
      expect(account.tokens.length).toBeGreaterThan(1);
    });
    expect(new Set(account.tokens)).toEqual(new Set(['Bearer token-of-alice']));
  });

  it('are sent only for the account that is signed in', async () => {
    const account = fakeAccount();
    seedState({ unsaved: ['theme'] });
    applyTheme('dark');
    // The first read is alice's, every later one bob's.
    getUser.mockImplementation(() => Promise.resolve(userOf('bob')));
    getUser.mockImplementationOnce(() => Promise.resolve(userOf('alice')));

    start();
    await settled();

    expect(account.patches).toEqual([]);
    expect(account.tokens).toEqual([]);
  });

  it('are repeated only for the same account', async () => {
    const account = fakeAccount();
    account.rejections = 1;
    seedState({ unsaved: ['theme'] });
    applyTheme('dark');
    tryRenewToken.mockImplementation(() => {
      signedIn.sub = 'bob';
      return Promise.resolve('token-of-bob');
    });

    start();
    await settled();

    expect(account.tokens).toEqual(['Bearer token-of-alice']);
    expect(account.patches).toEqual([]);
  });

  it('are repeated after the token is renewed', async () => {
    const account = fakeAccount();
    account.rejections = 1;
    seedState({ unsaved: ['theme'] });
    applyTheme('dark');
    tryRenewToken.mockResolvedValue('renewed');

    start();

    await waitFor(() => {
      expect(account.values.theme).toBe('dark');
    });
    expect(account.tokens).toHaveLength(2);
  });
});

describe('a local copy that changes hands while a request is on its way', () => {
  it('takes nothing from the answer', async () => {
    const account = fakeAccount({ theme: 'light' });
    seedState({});
    applyTheme('dark');
    account.hold();
    server.use(
      http.get('*/api/persons/me/preferences', async () => {
        await account.gate();
        return HttpResponse.json(account.values);
      }),
    );
    start();
    await settled();

    seedState({ owner: 'bob' });
    account.release();
    await settled();

    expect(storedTheme()).toBe('dark');
    expect(readSyncState()).toMatchObject({ owner: 'bob', differences: [] });
  });

  it('is not sent on by the second half of the first meeting', async () => {
    const account = fakeAccount();
    seedState({ adopted: false, unsaved: ['theme'] });
    applyTheme('dark');
    seedPrefs({ weightUnit: 'lb' });
    account.hold();
    start();
    await waitFor(() => {
      expect(account.patches).toHaveLength(1);
    });

    seedState({ owner: 'bob' });
    account.release();
    await settled();

    expect(account.patches).toHaveLength(1);
  });

  it('is not sent after somebody else has claimed it', async () => {
    const account = fakeAccount();
    start();
    await adopted();
    await settled();
    const before = account.tokens.length;

    seedState({ owner: 'bob', unsaved: ['theme'] });
    window.dispatchEvent(new Event('online'));
    await settled();

    expect(account.tokens).toHaveLength(before);
  });
});
