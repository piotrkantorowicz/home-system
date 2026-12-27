import { ToastProvider } from '@shared/context/ToastContext';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { LogWaterButton } from './LogWaterButton';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const BASE = 'http://localhost:5050';

function renderButton(config: object | null) {
  server.use(http.get(`${BASE}/api/v1/hydration/config`, () => HttpResponse.json(config)));
  render(
    <ToastProvider>
      <LogWaterButton date="2026-10-03" />
    </ToastProvider>,
    { wrapper: createWrapper() },
  );
}

describe('LogWaterButton', () => {
  it('logs an amount for the day without leaving the page', async () => {
    let sent: unknown;
    server.use(
      http.post(`${BASE}/api/v1/hydration/intake`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json('new', { status: 201 });
      }),
    );
    renderButton({ dailyWaterTargetMl: 2500, glassSizeMl: 400, trackWaterIntake: true });

    await userEvent.click(await screen.findByRole('button', { name: 'dashboard.log_water' }));
    await userEvent.click(await screen.findByRole('button', { name: '400' }));
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/ }));

    await waitFor(() => {
      expect(sent).toEqual({ date: '2026-10-03', amountMl: 400 });
    });
  });

  it('is offered to a person who never saved water settings', async () => {
    renderButton(null);

    expect(await screen.findByRole('button', { name: 'dashboard.log_water' })).toBeInTheDocument();
  });

  it('is never shown while water tracking is off, also not before that is known', async () => {
    const shown: boolean[] = [];
    const look = () =>
      shown.push(screen.queryByRole('button', { name: 'dashboard.log_water' }) !== null);
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    const answered = vi.fn();
    server.events.on('response:mocked', answered);

    renderButton({ dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: false });
    look();
    await waitFor(() => {
      expect(answered).toHaveBeenCalled();
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    look();

    observer.disconnect();
    server.events.removeListener('response:mocked', answered);
    expect(shown).not.toContain(true);
  });
});
