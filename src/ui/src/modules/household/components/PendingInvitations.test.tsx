import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { householdModule } from '../index';

import { PendingInvitations } from './PendingInvitations';

import { server } from '@/test/mocks/server';
import { pinClock, restoreClock } from '@/test/utils/clock';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ user: { profile: { sub: 'me' } } }),
}));

beforeEach(() => {
  pinClock('2026-12-20T12:00:00+01:00');
  initI18n([householdModule]);
  server.use(
    http.get('http://localhost:5050/api/households/:id/invitations', () =>
      HttpResponse.json([
        {
          id: 'i1',
          email: 'bea@example.com',
          role: 'Adult',
          createdAt: '2026-12-15T10:00:00Z',
          // Already the next day in Warsaw.
          expiresAt: '2026-12-22T23:30:00Z',
        },
      ]),
    ),
  );
});

afterEach(async () => {
  restoreClock();
  await i18n.changeLanguage('en');
});

it.each([
  ['en', /Expires 23 Dec 2026$/],
  ['pl', /Wygasa 23 gru 2026$/],
])('says in the app language on which local day an invitation expires (%s)', async (lang, text) => {
  await i18n.changeLanguage(lang);
  render(<PendingInvitations id="h1" owner />, { wrapper: createWrapper() });

  expect(await screen.findByText(text)).toBeInTheDocument();
});
