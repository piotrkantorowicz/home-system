import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';

import { notificationsModule } from '../index';

import { NotificationsPanel } from './NotificationsPanel';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

function renderBell(total: number) {
  server.use(
    http.get('http://localhost:5050/api/notifications/unread-count', () =>
      HttpResponse.json({ total }),
    ),
    http.get('http://localhost:5050/api/notifications', () =>
      HttpResponse.json({ items: [], totalCount: 0, page: 1, pageSize: 10 }),
    ),
  );
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <MemoryRouter>
        <NotificationsPanel />
      </MemoryRouter>
    </Wrapper>,
  );
}

describe('unread count on the notifications bell', () => {
  beforeAll(() => {
    initI18n([notificationsModule]);
  });

  it.each([
    ['en', 12, 'Open notifications, 12 unread'],
    ['pl', 1, 'Otwórz powiadomienia, 1 nieprzeczytane'],
    ['pl', 3, 'Otwórz powiadomienia, 3 nieprzeczytane'],
    ['pl', 12, 'Otwórz powiadomienia, 12 nieprzeczytanych'],
  ])('is part of the button name in %s for %i', async (language, total, name) => {
    await i18n.changeLanguage(language);

    renderBell(total);

    expect(await screen.findByRole('button', { name })).toBeInTheDocument();
  });

  it('labels the badge in the active language', async () => {
    await i18n.changeLanguage('pl');

    renderBell(12);

    expect(await screen.findByLabelText('12 nieprzeczytanych')).toHaveTextContent('9+');
  });
});
