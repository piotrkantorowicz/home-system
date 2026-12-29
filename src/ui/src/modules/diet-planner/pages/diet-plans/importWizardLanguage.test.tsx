/** The review step with the real translations; the other wizard tests replace them with their keys. */
import { ToastProvider } from '@shared/context/ToastContext';
import sharedEn from '@shared/locales/en.json';
import sharedPl from '@shared/locales/pl.json';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { http, HttpResponse } from 'msw';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { createWrapper } from '../../../../test/utils/queryWrapper';
import en from '../../locales/en.json';
import pl from '../../locales/pl.json';

import ImportWizard from './ImportWizard';

import { server } from '@/test/mocks/server';

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue(null),
  tryRenewToken: vi.fn().mockResolvedValue(null),
  redirectToLogin: vi.fn(),
}));

const issues = [
  {
    severity: 'warning',
    category: 'conflict',
    path: 'schedule[0].meals[0].type',
    item: null,
    message: 'Lunch on 2026-12-22 already has a planned meal; the imported meal will be added.',
    resolution: null,
    code: 'SlotOccupiedAddsMeal',
    values: { name: 'Lunch', date: '2026-12-22' },
  },
  {
    severity: 'error',
    category: 'validation',
    path: 'recipes[0].ingredients[0].unit',
    item: null,
    message: "Unit 'szklanka' of 'Milk' in 'Soup' is not supported.",
    resolution: null,
    code: 'IngredientUnitUnsupported',
    values: { name: 'Milk', recipe: 'Soup', unit: 'szklanka' },
  },
  {
    severity: 'error',
    category: 'validation',
    path: null,
    item: null,
    message: 'A finding from a newer server.',
    resolution: null,
    code: 'FromTheFuture',
    values: {},
  },
];

async function reviewIn(lng: 'en' | 'pl') {
  server.use(
    http.post('http://localhost:5050/api/v1/meals/validate', () =>
      HttpResponse.json({
        valid: false,
        canProceed: false,
        summary: { errors: 2, warnings: 1, info: 0 },
        issues,
        plan: null,
      }),
    ),
  );
  const i18n = createInstance();
  await i18n.init({
    lng,
    resources: {
      en: { translation: { ...sharedEn, ...en } },
      pl: { translation: { ...sharedPl, ...pl } },
    },
    interpolation: { escapeValue: false },
  });
  const Wrapper = createWrapper();
  render(
    <I18nextProvider i18n={i18n}>
      <Wrapper>
        <ToastProvider>
          <MemoryRouter>
            <ImportWizard />
          </MemoryRouter>
        </ToastProvider>
      </Wrapper>
    </I18nextProvider>,
  );
  await userEvent.click(
    screen.getByRole('button', {
      name: (lng === 'pl' ? pl : en).import_wizard.upload.try_sample,
    }),
  );
  return i18n;
}

describe('ImportWizard messages', () => {
  it('shows errors and warnings in Polish', async () => {
    await reviewIn('pl');

    expect(
      await screen.findByText(
        'Lunch w dniu 22 gru 2026 ma już zaplanowany posiłek. Importowany zostanie dodany obok niego.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Jednostka „szklanka” produktu „Milk” w przepisie „Soup” nie jest obsługiwana.',
      ),
    ).toBeInTheDocument();
  });

  it('writes them again when the language changes', async () => {
    const i18n = await reviewIn('pl');
    await screen.findByText(/22 gru 2026/);

    await act(() => i18n.changeLanguage('en'));

    expect(screen.getByText(/Lunch on 22 Dec 2026 already has a planned meal/)).toBeInTheDocument();
  });

  it('shows the text of the server for a finding it does not know', async () => {
    await reviewIn('pl');

    expect(await screen.findByText('A finding from a newer server.')).toBeInTheDocument();
  });
});
