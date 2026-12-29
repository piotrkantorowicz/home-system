import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { budgetModule } from '../index';

import { BudgetSetup } from './BudgetSetup';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('@shared/api/tokenInterceptor', () => ({
  getValidToken: vi.fn().mockResolvedValue('token'),
  tryRenewToken: vi.fn(),
  redirectToLogin: vi.fn(),
}));

async function setUp(answer: () => Response) {
  server.use(http.post('http://localhost:5050/api/budget', answer));
  render(<BudgetSetup />, { wrapper: createWrapper() });
  await userEvent.click(screen.getByRole('button', { name: 'Set up Budget' }));
}

describe('a budget that could not be set up', () => {
  beforeEach(() => {
    initI18n([budgetModule]);
  });

  it('does not blame the currency when there was no answer', async () => {
    await setUp(() => HttpResponse.error());

    expect(await screen.findByText('Could not set up Budget. Try again.')).toBeInTheDocument();
  });

  it('names the currency when the household already uses another one', async () => {
    await setUp(() => new HttpResponse(null, { status: 409 }));

    expect(
      await screen.findByText(
        'Could not set up Budget. This household already uses a different currency.',
      ),
    ).toBeInTheDocument();
  });
});
