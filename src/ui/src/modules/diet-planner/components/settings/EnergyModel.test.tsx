import { initI18n } from '@shared/lib/i18n';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dietPlannerModule } from '../../index';

import { EnergyModel } from './EnergyModel';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

interface Scenario {
  current?: number | null;
  target?: number | null;
  /** Positive is a deficit, as the server sends it. */
  deficit?: number;
  goalDate?: string | null;
}

function serve({ current = 80, target = 75, deficit = 400, goalDate = null }: Scenario = {}) {
  server.use(
    http.get(`${API}/profile`, () =>
      HttpResponse.json({ currentWeightKg: current, targetWeightKg: target }),
    ),
    http.get(`${API}/profile/prediction`, () =>
      HttpResponse.json({
        bmr: 1700,
        tdee: 2400,
        dailyDeficit: deficit,
        weeklyWeightChange: deficit > 0 ? -1 : 1,
        estimatedGoalDate: goalDate,
        currentBmi: 26.1,
        targetBmi: null,
      }),
    ),
  );
}

async function renderModel() {
  render(<EnergyModel />, { wrapper: createWrapper() });
  await screen.findByText('BMR');
}

const value = (label: string) => screen.getByText(label).nextElementSibling;

function useLanguage(language: 'en' | 'pl') {
  localStorage.setItem('home-system-lang', language);
  initI18n([dietPlannerModule]);
}

beforeEach(() => {
  useLanguage('en');
});

afterEach(() => {
  localStorage.removeItem('home-system-lang');
  vi.unstubAllEnvs();
});

describe('EnergyModel', () => {
  it('shows an empty state with an Add details link, never NaN', async () => {
    server.use(http.get(`${API}/goals`, () => HttpResponse.json(null)));
    render(<EnergyModel />, { wrapper: createWrapper() });

    expect(await screen.findByRole('link', { name: /add details/i })).toHaveAttribute(
      'href',
      '#profile-details',
    );
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('shows a deficit that leads to the target in green, without a warning', async () => {
    serve();
    await renderModel();

    expect(value('Daily deficit')).toHaveTextContent('−400');
    await waitFor(() => {
      expect(value('Daily deficit')).toHaveClass('text-good');
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'Daily surplus'],
    ['pl', 'Dzienna nadwyżka'],
  ] as const)('names a surplus and does not show it in green (%s)', async (language, label) => {
    useLanguage(language);
    serve({ target: 90, deficit: -300 });
    await renderModel();

    expect(value(label)).toHaveTextContent('+300');
    expect(value(label)).not.toHaveClass('text-good');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    [-0.5, '0'],
    [0.5, '−1'],
  ])('takes the sign and the label of %s kcal from the shown number', async (deficit, shown) => {
    serve({ deficit });
    await renderModel();

    expect(value('Daily deficit')).toHaveTextContent(new RegExp(`^${shown}$`));
  });

  it.each([
    ['en', 'above', 90, 400, /target weight is above your current weight.*deficit/i],
    ['en', 'below', 75, -300, /target weight is below your current weight.*surplus/i],
    ['pl', 'above', 90, 400, /waga docelowa jest wyższa od aktualnej.*deficyt/i],
    ['pl', 'below', 75, -300, /waga docelowa jest niższa od aktualnej.*nadwyżkę/i],
  ] as const)(
    'warns that the calories lead away from a target %s the current weight (%s)',
    async (language, _side, target, deficit, warning) => {
      useLanguage(language);
      serve({ target, deficit });
      await renderModel();

      expect(await screen.findByRole('status')).toHaveTextContent(warning);
    },
  );

  it('does not show a contradicting deficit in green', async () => {
    serve({ target: 90 });
    await renderModel();
    await screen.findByRole('status');

    expect(value('Daily deficit')).not.toHaveClass('text-good');
  });

  it('does not show a deficit in green while the profile cannot be read', async () => {
    serve({ target: 90 });
    server.use(http.get(`${API}/profile`, () => new HttpResponse(null, { status: 500 })));
    await renderModel();

    expect(value('Daily deficit')).not.toHaveClass('text-good');
  });

  it.each([
    ['there is no target', { target: null }],
    ['the weight is at the target', { target: 80 }],
    ['the calories are in balance', { target: 90, deficit: 0 }],
  ])('does not warn when %s', async (_case, scenario) => {
    serve(scenario);
    await renderModel();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['en', 'Estimated goal date', 'March 1, 2027'],
    ['pl', 'Szacowana data celu', '1 marca 2027'],
  ] as const)(
    'shows the estimated goal date on the same day west of UTC (%s)',
    async (language, label, date) => {
      vi.stubEnv('TZ', 'America/New_York');
      useLanguage(language);
      serve({ goalDate: '2027-03-01' });
      await renderModel();

      expect(value(label)).toHaveTextContent(date);
    },
  );

  it('leaves the goal date out when the server has none', async () => {
    serve();
    await renderModel();

    expect(screen.queryByText('Estimated goal date')).not.toBeInTheDocument();
  });
});
