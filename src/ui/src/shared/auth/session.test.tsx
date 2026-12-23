import { redirectToLogin } from '@shared/api/tokenInterceptor';
import { Dialog, DialogContent, DialogTitle } from '@shared/components/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuthProvider } from './AuthProvider';
import { ProtectedRoute } from './ProtectedRoute';
import { userManager } from './userManager';

const userKey = `oidc.user:${userManager.settings.authority}:${userManager.settings.client_id}`;

function renderSignedIn() {
  localStorage.setItem(
    userKey,
    JSON.stringify({
      access_token: 'token',
      token_type: 'Bearer',
      profile: { sub: 'me' },
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  const client = new QueryClient();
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
});
