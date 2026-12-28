import { storedTheme } from '@shared/lib/themeStore';
import { render, waitFor } from '@testing-library/react';
import { RouterProvider } from 'react-router-dom';

import { fakeAccount } from '../test/mocks/preferences';

import { createRouter } from './router';

import type * as Household from '@modules/household';
import type { ReactNode } from 'react';

const passThrough = vi.hoisted(
  () =>
    ({ children }: { children?: ReactNode }) =>
      children,
);
const user = vi.hoisted(() => ({
  profile: { sub: 'alice' },
  access_token: 'token-of-alice',
  expired: false,
}));

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user }) }));
vi.mock('@shared/auth/userManager', () => ({
  userManager: { getUser: () => Promise.resolve(user) },
}));
vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: () => Promise.resolve(user.access_token),
  tryRenewToken: () => Promise.resolve(null),
  redirectToLogin: () => undefined,
}));
vi.mock('@shared/auth/ProtectedRoute', () => ({ ProtectedRoute: passThrough }));
vi.mock('@shared/components/layout/AppShell', () => ({ AppShell: () => null }));
vi.mock('@modules/diet-planner/components/ShoppingCheckSync', () => ({
  ShoppingCheckSync: () => null,
}));
vi.mock('@modules/household', async (importOriginal) => ({
  ...(await importOriginal<typeof Household>()),
  HouseholdProvider: passThrough,
}));

beforeEach(() => {
  localStorage.clear();
});

describe('the signed-in part of the app', () => {
  it('takes over the settings saved with the account', async () => {
    fakeAccount({ theme: 'dark' });

    render(<RouterProvider router={createRouter()} />);

    await waitFor(() => {
      expect(storedTheme()).toBe('dark');
    });
  });
});
