import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { User } from 'oidc-client-ts';
import { useAuth } from 'react-oidc-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from './AuthProvider';
import { userManager } from './userManager';

const person = (sub: string) =>
  new User({
    access_token: `token-${sub}`,
    token_type: 'Bearer',
    profile: { sub, iss: 'issuer', aud: 'client', exp: 0, iat: 0 },
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });

/** What the manager does with a new user, in the order of oidc-client-ts. */
async function load(user: User) {
  await userManager.storeUser(user);
  await userManager.events.load(user);
}

function CurrentPerson() {
  const auth = useAuth();
  return <p>{auth.error?.message ?? auth.user?.profile.sub ?? 'nobody'}</p>;
}

function stubLocation(search: string, reload: () => void) {
  vi.stubGlobal('location', {
    href: `http://localhost/callback${search}`,
    origin: 'http://localhost',
    pathname: '/callback',
    search,
    hash: '',
    reload,
  });
}

function renderAt(search: string) {
  const reload = vi.fn();
  stubLocation(search, reload);
  const client = new QueryClient();
  client.setQueryData(['meals'], 'of the first person');
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <CurrentPerson />
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { client, reload };
}

describe('useSessionSync, when the person changes', () => {
  beforeEach(async () => {
    localStorage.clear();
    await userManager.storeUser(person('first'));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await act(() => userManager.removeUser());
  });

  async function signInAsSecond() {
    vi.spyOn(userManager, 'signinCallback').mockImplementation(async () => {
      // The token request takes longer than reading the stored user.
      await new Promise((resolve) => setTimeout(resolve, 20));
      await load(person('second'));
      return person('second');
    });
    const result = renderAt('?code=once&state=once');
    expect(await screen.findByText('second')).toBeInTheDocument();
    return result;
  }

  it('finishes a sign-in without a reload and drops cached data', async () => {
    const { client, reload } = await signInAsSecond();

    // The code in the address works once: a reload would end in an authentication error.
    expect(reload).not.toHaveBeenCalled();
    expect(client.getQueryData(['meals'])).toBeUndefined();
  });

  it('does not reload when that session is renewed later', async () => {
    const { reload } = await signInAsSecond();
    stubLocation('', reload);

    await act(() => load(person('second')));

    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads when another tab signs in as somebody else', async () => {
    const { reload } = renderAt('');
    expect(await screen.findByText('first')).toBeInTheDocument();

    await act(() => load(person('second')));

    await waitFor(() => {
      expect(reload).toHaveBeenCalledOnce();
    });
  });
});
