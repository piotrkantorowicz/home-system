import { dietPlannerModule } from '@modules/diet-planner';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HydrationConfigForm } from './HydrationConfigForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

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
});
