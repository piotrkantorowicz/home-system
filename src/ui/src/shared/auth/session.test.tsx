import { queryClient as appQueryClient } from '@shared/api/queryClient';
import { redirectToLogin, tryRenewToken } from '@shared/api/tokenInterceptor';
import { Banner, Dialog, DialogContent, DialogTitle } from '@shared/components/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useAuth } from 'react-oidc-context';
import { Link, MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from './AuthProvider';
import { ProtectedRoute } from './ProtectedRoute';
import { SessionLostDialog } from './SessionLostDialog';
import { rearmSessionLost, setSessionLost } from './sessionLost';
import { userManager } from './userManager';

import type { UserManager } from 'oidc-client-ts';
import type { ReactNode } from 'react';

import { server } from '@/test/mocks/server';

const userKey = `oidc.user:${userManager.settings.authority}:${userManager.settings.client_id}`;

function SignOut() {
  const auth = useAuth();
  return <button onClick={() => void auth.signoutRedirect()}>sign out</button>;
}

function renderSignedIn(expiresIn = 3600, client = new QueryClient(), extra?: ReactNode) {
  localStorage.setItem(
    userKey,
    JSON.stringify({
      access_token: 'token',
      refresh_token: 'refresh',
      token_type: 'Bearer',
      profile: { sub: 'me' },
      expires_at: Math.floor(Date.now() / 1000) + expiresIn,
    }),
  );
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <ProtectedRoute>
          <Dialog open>
            <DialogContent>
              <DialogTitle>Form</DialogTitle>
              <input aria-label="note" />
              {extra}
            </DialogContent>
          </Dialog>
        </ProtectedRoute>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return client;
}

describe('session', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    // The manager caches the discovery document; each test serves its own. `_metadata` is private
    // to oidc-client-ts 3.x: if a version renames it, tests that serve a failing document break.
    Reflect.set(userManager.metadataService, '_metadata', null);
  });
  afterEach(async () => {
    setSessionLost(false);
    await act(() => userManager.removeUser());
  });

  it('applies a sign-out from another tab and drops cached data', async () => {
    const client = renderSignedIn();
    await screen.findByLabelText('note');
    client.setQueryData(['secret'], 'data');

    act(() => {
      localStorage.removeItem(userKey);
      window.dispatchEvent(new StorageEvent('storage', { key: userKey }));
    });

    expect(await screen.findByRole('button', { name: /sign_in|sign in/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('note')).not.toBeInTheDocument();
    expect(client.getQueryData(['secret'])).toBeUndefined();
  });

  it('asks to sign in over an open form and keeps what was typed', async () => {
    renderSignedIn();
    await userEvent.type(await screen.findByLabelText('note'), 'typed');

    act(() => {
      redirectToLogin();
    });

    expect(await screen.findByText(/lost_title|session has ended/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('typed')).toBeInTheDocument();
  });

  // The library renews 120 s before expiry, so a token with 122 s left is renewed within seconds.
  function authentik(token: () => Response) {
    const authority = userManager.settings.authority;
    let calls = 0;
    server.use(
      http.get(`${authority}userinfo/`, () => HttpResponse.json({ sub: 'me' })),
      http.get(`${authority}.well-known/openid-configuration`, () =>
        HttpResponse.json({
          issuer: authority,
          authorization_endpoint: `${authority}authorize/`,
          token_endpoint: `${authority}token/`,
          userinfo_endpoint: `${authority}userinfo/`,
          end_session_endpoint: `${authority}end-session/`,
        }),
      ),
      http.post(`${authority}token/`, () => {
        calls += 1;
        return token();
      }),
    );
    return () => calls;
  }

  it.each([
    ['refused', () => HttpResponse.json({ error: 'invalid_grant' }, { status: 400 }), true],
    ['unreachable', () => HttpResponse.error(), false],
  ])('keeps the form when the automatic renewal is %s', async (_name, answer, lost) => {
    const calls = authentik(answer);
    renderSignedIn(122);
    await userEvent.type(await screen.findByLabelText('note'), 'typed');

    await waitFor(
      () => {
        expect(calls()).toBeGreaterThan(0);
      },
      { timeout: 8000 },
    );
    // A refusal is only believed after waiting for another tab's token.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1500)));

    expect(screen.getByDisplayValue('typed')).toBeInTheDocument();
    expect(screen.queryByText('Authentication Error')).not.toBeInTheDocument();
    expect(screen.queryByText(/lost_title|session has ended/i) !== null).toBe(lost);
  });

  it('keeps a closed dialog closed for background reads, not for a user action', async () => {
    renderSignedIn(3600, appQueryClient);
    await screen.findByLabelText('note');
    act(() => {
      redirectToLogin();
    });
    await userEvent.keyboard('{Escape}');

    act(() => {
      redirectToLogin();
    });
    expect(screen.queryByText(/lost_title|session has ended/i)).not.toBeInTheDocument();

    await act(() =>
      appQueryClient
        .getMutationCache()
        .build(appQueryClient, {
          mutationFn: () => {
            redirectToLogin();
            return Promise.resolve();
          },
        })
        .execute(undefined),
    );
    expect(screen.getByText(/lost_title|session has ended/i)).toBeInTheDocument();
    rearmSessionLost();
    appQueryClient.clear();
  });

  it('shows a failure when the popup is closed, and reloads every query after sign-in', async () => {
    const popup = { closed: false, focus: vi.fn(), close: vi.fn(), location: { replace: vi.fn() } };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    authentik(() => HttpResponse.error());
    const client = renderSignedIn();
    await screen.findByLabelText('note');
    act(() => {
      redirectToLogin();
    });
    const signIn = screen.getByRole('button', { name: /sign_in|sign in/i });

    await userEvent.click(signIn);
    expect(signIn).toBeDisabled();
    popup.closed = true;
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(signIn).toBeEnabled();
    open.mockRestore();

    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const signinPopup = vi.spyOn(userManager, 'signinPopup').mockResolvedValue({} as never);
    await userEvent.click(signIn);
    expect(signinPopup).toHaveBeenCalledWith({ popupAbortOnClose: true });
    expect(invalidate).toHaveBeenCalledWith();
    signinPopup.mockRestore();
  });

  /** What the winning tab leaves in the shared store. */
  function storeWinner() {
    localStorage.setItem(
      userKey,
      JSON.stringify({
        access_token: 'winner',
        refresh_token: 'rotated',
        token_type: 'Bearer',
        profile: { sub: 'me' },
        expires_at: Math.floor(Date.now() / 1000) + 300,
      }),
    );
  }

  const refusal = () => HttpResponse.json({ error: 'invalid_grant' }, { status: 400 });

  it('does not flag a session whose token another tab renewed a moment later', async () => {
    const calls = authentik(() => {
      setTimeout(storeWinner, 300);
      return refusal();
    });
    renderSignedIn(122);
    await screen.findByLabelText('note');

    await waitFor(
      () => {
        expect(calls()).toBeGreaterThan(0);
      },
      { timeout: 8000 },
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 1500)));

    expect(screen.queryByText(/lost_title|session has ended/i)).not.toBeInTheDocument();
  });

  it('hands a rejected request the token another tab stored', async () => {
    authentik(() => {
      storeWinner();
      return refusal();
    });
    renderSignedIn();
    await screen.findByLabelText('note');

    await expect(tryRenewToken()).resolves.toBe('winner');
  });

  it('renews once when two tabs renew at the same moment', async () => {
    let queue: Promise<unknown> = Promise.resolve();
    // jsdom has no Web Locks; this one only takes turns, which is all the renewal needs.
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        // The callback is the last argument, with or without options.
        request: (...args: unknown[]) =>
          (queue = queue.then(args.at(-1) as () => Promise<unknown>)),
      },
    });
    const calls = authentik(() =>
      HttpResponse.json({ access_token: 'a2', refresh_token: 'r2', expires_in: 300 }),
    );
    renderSignedIn();
    await screen.findByLabelText('note');
    const Manager = userManager.constructor as new (s: typeof userManager.settings) => UserManager;

    const tabs = [userManager, new Manager(userManager.settings)];
    await act(() => Promise.all(tabs.map((tab) => tab.signinSilent())));

    expect(calls()).toBe(1);
    Reflect.deleteProperty(navigator, 'locks');
  });

  it('brings a closed dialog back on the next page and on Retry, not otherwise', async () => {
    const lost = /lost_title|session has ended/i;
    localStorage.setItem(userKey, '');
    render(
      <MemoryRouter>
        <Link to="/other">go</Link>
        <Banner variant="error" onRetry={redirectToLogin}>
          x
        </Banner>
        <QueryClientProvider client={new QueryClient()}>
          <SessionLostDialog />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    const close = () => userEvent.keyboard('{Escape}');

    act(redirectToLogin);
    await close();
    act(redirectToLogin);
    expect(screen.queryByText(lost)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'go' }));
    expect(screen.getByText(lost)).toBeInTheDocument();

    await close();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(screen.getByText(lost)).toBeInTheDocument();
  });

  it('shows a failed sign-out and keeps the form', async () => {
    server.use(
      http.post('*/authentik/application/o/revoke/', () => HttpResponse.error()),
      http.get(`${userManager.settings.authority}.well-known/openid-configuration`, () =>
        HttpResponse.error(),
      ),
    );
    renderSignedIn(3600, new QueryClient(), <SignOut />);
    await userEvent.type(await screen.findByLabelText('note'), 'typed');

    await userEvent.click(screen.getByRole('button', { name: 'sign out' }));

    expect(await screen.findByText(/action_failed|did not work/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('typed')).toBeInTheDocument();
  });

  it('signs out even when token revocation fails', async () => {
    authentik(() => HttpResponse.error());
    const revoked: (string | null)[] = [];
    server.use(
      http.post('*/revoke/', async ({ request }) => {
        revoked.push(new URLSearchParams(await request.text()).get('token'));
        return HttpResponse.error();
      }),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderSignedIn(3600, new QueryClient(), <SignOut />);
    await screen.findByLabelText('note');

    await userEvent.click(screen.getByRole('button', { name: 'sign out' }));

    await waitFor(() => {
      expect(localStorage.getItem(userKey)).toBeNull();
    });
    expect(screen.queryByText(/action_failed|did not work/i)).not.toBeInTheDocument();
    expect(revoked).toEqual(['refresh', 'token']);
    warn.mockRestore();
  });

  describe('with a renewal that hangs', () => {
    afterEach(() => {
      vi.useRealTimers();
      Reflect.deleteProperty(navigator, 'locks');
    });

    function stubLocks(request: unknown) {
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    }

    /** Lets a minute pass, then reports how the renewal ended. */
    async function renewForAMinute() {
      let outcome = 'pending';
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      void userManager.signinSilent().then(
        (user) => (outcome = user?.access_token ?? 'no user'),
        (error: unknown) => (outcome = (error as Error).name),
      );
      for (let second = 0; second < 60; second++) {
        await act(() => vi.advanceTimersByTimeAsync(1000));
      }
      return outcome;
    }

    it('gives up on a token request that never answers and releases the lock', async () => {
      let held = false;
      stubLocks(async (...args: unknown[]) => {
        const run = args.at(-1) as () => Promise<unknown>;
        held = true;
        try {
          return await run();
        } finally {
          held = false;
        }
      });
      authentik(() => new Promise<never>(() => undefined) as unknown as Response);
      renderSignedIn();
      await screen.findByLabelText('note');

      // ErrorTimeout in a browser; under jsdom fetch throws another realm's DOMException, which
      // oidc-client-ts passes on as is. Neither is a refusal.
      await expect(renewForAMinute()).resolves.toMatch(/^(ErrorTimeout|AbortError)$/);

      expect(held).toBe(false);
      expect(screen.queryByText(/lost_title|session has ended/i)).not.toBeInTheDocument();
    });

    it('renews without a lock that another tab never releases', async () => {
      stubLocks(
        (_: string, options: LockOptions) =>
          new Promise((_resolve, reject) => {
            (options as Partial<LockOptions>).signal?.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }),
      );
      authentik(() =>
        HttpResponse.json({ access_token: 'a2', refresh_token: 'r2', expires_in: 300 }),
      );
      renderSignedIn();
      await screen.findByLabelText('note');

      await expect(renewForAMinute()).resolves.toBe('a2');

      expect(screen.queryByText(/lost_title|session has ended/i)).not.toBeInTheDocument();
    });
  });
});
