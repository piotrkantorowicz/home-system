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
  const form = (current?: { id: string; name: string }) => (
    <Wrapper>
      <ToastProvider>
        <HouseholdNameForm {...(current ? { household: current } : {})} />
      </ToastProvider>
    </Wrapper>
  );
  const { rerender } = render(form(household));
  return {
    /** The household was read again, with this name. */
    refetched: (name: string) => {
      rerender(form({ id: 'home-1', name }));
    },
  };
}

/** Whether the browser would ask before a reload, as it does for unsaved input. */
function isUnsaved() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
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
    ['en', 'Save', 'Could not rename the household. Try again.'],
    ['pl', 'Zapisz', 'Nie udało się zmienić nazwy domu. Spróbuj ponownie.'],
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

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save this change. Try again.',
    );
  });

  it.each([
    ['en', 'Get started', 'You already belong to a household.'],
    ['pl', 'Rozpocznij', 'Należysz już do domu.'],
  ])('says in %s why a second household was refused', async (language, start, message) => {
    await i18n.changeLanguage(language);
    server.use(
      http.post(`${BASE}/api/households`, () =>
        HttpResponse.json(
          { code: 'household.already_in_household', detail: 'Server text.' },
          { status: 422 },
        ),
      ),
    );
    renderForm();

    await userEvent.click(screen.getByRole('button', { name: start }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('Server text.')).not.toBeInTheDocument();
  });
});

describe('HouseholdNameForm unsaved input', () => {
  it('is not unsaved when another member renamed the household', async () => {
    const { refetched } = renderForm({ id: 'home-1', name: 'Our home' });
    refetched('Their name');
    expect(isUnsaved()).toBe(false);

    await userEvent.type(screen.getByRole('textbox'), ' 2');
    expect(isUnsaved()).toBe(true);
  });

  it('counts the first name as a change after a rename was saved', async () => {
    server.use(
      http.put(`${BASE}/api/households/home-1`, () => new HttpResponse(null, { status: 204 })),
    );
    const { refetched } = renderForm({ id: 'home-1', name: 'Our home' });
    const input = screen.getByRole('textbox');
    await userEvent.type(input, ' 2');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Household name saved.');
    refetched('Our home 2');
    expect(isUnsaved()).toBe(false);

    await userEvent.type(input, '{Backspace}{Backspace}');
    expect(input).toHaveValue('Our home');
    expect(isUnsaved()).toBe(true);
  });
});
