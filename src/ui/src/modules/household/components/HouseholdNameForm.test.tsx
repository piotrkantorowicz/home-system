import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { householdModule } from '../index';

import { HouseholdNameForm } from './HouseholdNameForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

const BASE = 'http://localhost:5050';

function renderForm(household?: { id: string; name: string }) {
  const Wrapper = createWrapper();
  return render(
    <Wrapper>
      <ToastProvider>
        <HouseholdNameForm {...(household ? { household } : {})} />
      </ToastProvider>
    </Wrapper>,
  );
}

beforeEach(() => {
  localStorage.clear();
  initI18n([householdModule]);
  server.use(
    http.put(`${BASE}/api/households/home-1`, () => new HttpResponse(null, { status: 500 })),
    http.post(`${BASE}/api/households`, () => new HttpResponse(null, { status: 500 })),
  );
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('HouseholdNameForm errors', () => {
  it.each([
    ['en', 'Save', 'Could not rename the household. Check your permissions and try again.'],
    ['pl', 'Zapisz', 'Nie udało się zmienić nazwy domu. Sprawdź uprawnienia i spróbuj ponownie.'],
  ])('says in %s that the rename failed', async (language, save, message) => {
    await i18n.changeLanguage(language);
    renderForm({ id: 'home-1', name: 'Our home' });

    await userEvent.type(screen.getByRole('textbox'), ' 2');
    await userEvent.click(screen.getByRole('button', { name: save }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('keeps the shared message when creating a household fails', async () => {
    renderForm();

    await userEvent.click(screen.getByRole('button', { name: 'Get started' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/may already belong/);
  });
});
