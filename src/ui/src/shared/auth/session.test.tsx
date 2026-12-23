import { queryClient as appQueryClient } from '@shared/api/queryClient';
import { redirectToLogin } from '@shared/api/tokenInterceptor';
import { Dialog, DialogContent, DialogTitle } from '@shared/components/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from './AuthProvider';
import { ProtectedRoute } from './ProtectedRoute';
import { rearmSessionLost, setSessionLost } from './sessionLost';
import { userManager } from './userManager';

import { server } from '@/test/mocks/server';

const userKey = `oidc.user:${userManager.settings.authority}:${userManager.settings.client_id}`;

function renderSignedIn(expiresIn = 3600, client = new QueryClient()) {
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
      http.get(`${authority}.well-known/openid-configuration`, () =>
        HttpResponse.json({
          issuer: authority,
          authorization_endpoint: `${authority}authorize/`,
          token_endpoint: `${authority}token/`,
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
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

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
});
