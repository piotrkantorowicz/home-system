import { dietPlannerModule } from '@modules/diet-planner';
import { queryKeys } from '@modules/diet-planner/api/queryKeys';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HydrationConfigForm } from './HydrationConfigForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

let stored: { dailyWaterTargetMl: number; glassSizeMl: number; trackWaterIntake: boolean };

async function renderSavableForm() {
  stored = { dailyWaterTargetMl: 2100, glassSizeMl: 250, trackWaterIntake: true };
  server.use(
    http.get(`${API}/hydration/config`, () => HttpResponse.json(stored)),
    http.put(`${API}/hydration/config`, async ({ request }) => {
      stored = (await request.json()) as typeof stored;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = createWrapper(client);
  render(
    <Wrapper>
      <ToastProvider>
        <HydrationConfigForm />
      </ToastProvider>
    </Wrapper>,
  );
  const target = await screen.findByLabelText(/daily water target/i);
  const save = screen.getByRole('button', { name: /save/i });
  await waitFor(() => {
    expect(target).toHaveValue(2100);
  });
  return { client, target, save };
}

describe('HydrationConfigForm', () => {
  beforeEach(() => {
    initI18n([dietPlannerModule]);
  });

  it("shows the settings only, without asking for today's entries", async () => {
    const intake = vi.fn();
    server.use(
      http.get(`${API}/hydration/config`, () =>
        HttpResponse.json({ dailyWaterTargetMl: 2100, glassSizeMl: 250, trackWaterIntake: true }),
      ),
      http.get(`${API}/hydration/intake`, () => {
        intake();
        return HttpResponse.json({ date: '2026-01-01', totalMl: 250, entries: [] });
      }),
    );
    const Wrapper = createWrapper();
    render(
      <Wrapper>
        <ToastProvider>
          <HydrationConfigForm />
        </ToastProvider>
      </Wrapper>,
    );

    expect(await screen.findByLabelText(/daily water target/i)).toHaveValue(2100);
    expect(screen.queryByText('Entries')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(intake).not.toHaveBeenCalled();
  });

  it('keeps the error of an invalid value when newer data arrives, until it is corrected', async () => {
    const { client, target, save } = await renderSavableForm();

    fireEvent.change(target, { target: { value: '2200' } });
    await userEvent.click(save);
    await screen.findByText('Settings saved successfully!');
    expect(stored.dailyWaterTargetMl).toBe(2200);

    fireEvent.change(target, { target: { value: '' } });
    await userEvent.click(save);
    await screen.findByRole('alert');

    stored = { ...stored, glassSizeMl: 300 };
    await client.invalidateQueries({ queryKey: queryKeys.hydration.config() });

    // The untouched field picking up the refetch proves the form re-synced.
    await screen.findByDisplayValue('300');
    expect(target).toHaveDisplayValue('');
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.change(target, { target: { value: '2300' } });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(stored.dailyWaterTargetMl).toBe(2200);
  });

  it('shows no error while typing after an invalid save was corrected and saved', async () => {
    const { target, save } = await renderSavableForm();

    fireEvent.change(target, { target: { value: '10050' } });
    await userEvent.click(save);
    await screen.findByRole('alert');
    fireEvent.change(target, { target: { value: '2200' } });
    await userEvent.click(save);
    await screen.findByText('Settings saved successfully!');

    await userEvent.clear(target);
    await userEvent.type(target, '10050');

    expect(target).toHaveDisplayValue('10050');
    expect(target).toBeValid();
  });
});
