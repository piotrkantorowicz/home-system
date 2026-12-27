import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { render, screen } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { dietPlannerModule } from '../index';

import Hydration from './Hydration';

import { server } from '@/test/mocks/server';
import { pinClock, restoreClock } from '@/test/utils/clock';
import { createWrapper } from '@/test/utils/queryWrapper';

const BASE = 'http://localhost:5050';

beforeEach(() => {
  pinClock('2026-12-16T12:00:00+01:00');
  initI18n([dietPlannerModule]);
  server.use(
    http.get(`${BASE}/api/v1/hydration/config`, () =>
      HttpResponse.json({
        id: 'c',
        userId: 'u',
        dailyWaterTargetMl: 2500,
        glassSizeMl: 250,
        trackWaterIntake: true,
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: null,
      }),
    ),
    http.get(`${BASE}/api/v1/hydration/intake`, () =>
      HttpResponse.json({ date: '2026-12-16', totalMl: 0, entries: [] }),
    ),
  );
});

afterEach(async () => {
  restoreClock();
  await i18n.changeLanguage('en');
});

it.each([
  ['en', 'Wed', '16 Dec'],
  ['pl', 'śr.', '16 gru'],
])('labels the days of the water chart in the app language (%s)', async (lang, weekday, day) => {
  await i18n.changeLanguage(lang);
  const Wrapper = createWrapper();
  render(
    <Wrapper>
      <ToastProvider>
        <MemoryRouter>
          <Hydration />
        </MemoryRouter>
      </ToastProvider>
    </Wrapper>,
  );

  expect(await screen.findByText(day)).toBeInTheDocument();
  expect(screen.getByText(weekday)).toBeInTheDocument();
});
