import { queryKeys } from '@modules/diet-planner/api/queryKeys';
import { ToastProvider } from '@shared/context/ToastContext';
import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import i18n, { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { dietPlannerModule } from '../../index';

import { BodyStatsForm } from './BodyStatsForm';
import { EnergyModel } from './EnergyModel';
import { WeightLogForm } from './WeightLogForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

let profile: {
  heightCm: number;
  currentWeightKg: number;
  targetWeightKg: number;
  gender: string | null;
  activityLevel: string | null;
};

beforeEach(() => {
  initI18n([dietPlannerModule]);
  profile = {
    heightCm: 180,
    currentWeightKg: 80,
    targetWeightKg: 75,
    gender: 'Female',
    activityLevel: 'Sedentary',
  };
  server.use(
    http.get(`${API}/profile`, () => HttpResponse.json(profile)),
    http.put(`${API}/profile`, async ({ request }) => {
      profile = (await request.json()) as typeof profile;
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${API}/weight-entries`, async ({ request }) => {
      const { weightKg } = (await request.json()) as { weightKg: number };
      profile = { ...profile, currentWeightKg: weightKg };
      return HttpResponse.json({ id: 'entry-1', created: true }, { status: 201 });
    }),
    http.get(`${API}/profile/prediction`, () =>
      HttpResponse.json({
        bmr: 1000 + profile.currentWeightKg,
        tdee: 2000,
        dailyDeficit: 500,
        weeklyWeightChange: -0.5,
        currentBmi: 25,
        targetBmi: 23,
        points: [],
      }),
    ),
  );
});

afterEach(__resetPreferences);

async function renderProfile() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = createWrapper(client);
  render(
    <Wrapper>
      <ToastProvider>
        <BodyStatsForm />
        <EnergyModel />
        <section aria-label="log">
          <WeightLogForm />
        </section>
      </ToastProvider>
    </Wrapper>,
  );
  await screen.findByDisplayValue('180');
  return { client };
}

async function logWeight(value: string) {
  const log = within(screen.getByRole('region', { name: 'log' }));
  await userEvent.type(log.getByLabelText(/weight \(kg\)/i), value);
  await userEvent.click(log.getByRole('button', { name: /log weight/i }));
}

const currentWeight = () => screen.getByLabelText(/current weight/i);
const height = () => screen.getByLabelText(/height/i);

describe('BodyStatsForm', () => {
  it('asks for the date of birth in Polish', async () => {
    localStorage.setItem('home-system-lang', 'pl');
    initI18n([dietPlannerModule]);
    try {
      await renderProfile();

      expect(screen.getByTestId('date-of-birth-picker')).toHaveTextContent('Wybierz datę');
      expect(screen.getByTestId('date-of-birth-picker')).toHaveAccessibleName(
        'Data urodzenia Wybierz datę',
      );
    } finally {
      localStorage.removeItem('home-system-lang');
    }
  });

  it('keeps a newly logged weight when another field is saved', async () => {
    await renderProfile();

    await logWeight('90');
    await waitFor(() => {
      expect(currentWeight()).toHaveDisplayValue('90');
    });

    fireEvent.change(height(), { target: { value: '181' } });
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(profile.heightCm).toBe(181);
    });
    expect(profile.currentWeightKg).toBe(90);
  });

  it('keeps an unsaved edit when a weight is logged', async () => {
    await renderProfile();

    fireEvent.change(height(), { target: { value: '185' } });
    await logWeight('90');

    await waitFor(() => {
      expect(currentWeight()).toHaveDisplayValue('90');
    });
    expect(height()).toHaveDisplayValue('185');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save profile/i })).toBeEnabled();
    });
  });

  it('keeps the error of an invalid value when newer data arrives, until it is corrected', async () => {
    const { client } = await renderProfile();
    const save = screen.getByRole('button', { name: /save profile/i });

    fireEvent.change(height(), { target: { value: '181' } });
    await userEvent.click(save);
    await screen.findByText('Profile saved successfully!');
    expect(profile.heightCm).toBe(181);

    fireEvent.change(height(), { target: { value: '301' } });
    await userEvent.click(save);
    await waitFor(() => {
      expect(height()).toBeInvalid();
    });

    profile = { ...profile, targetWeightKg: 70 };
    await client.invalidateQueries({ queryKey: queryKeys.profile.detail() });

    // The untouched field picking up the refetch proves the form re-synced.
    await waitFor(() => {
      expect(screen.getByLabelText(/target weight/i)).toHaveDisplayValue('70');
    });
    expect(height()).toHaveDisplayValue('301');
    expect(height()).toBeInvalid();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.change(height(), { target: { value: '182' } });
    await waitFor(() => {
      expect(height()).toBeValid();
    });
    expect(profile.heightCm).toBe(181);
  });

  it('drops the error of an untouched field when the server sends a valid value', async () => {
    const { client } = await renderProfile();
    const target = screen.getByLabelText(/target weight/i);
    profile = { ...profile, heightCm: 1800 };
    await client.invalidateQueries({ queryKey: queryKeys.profile.detail() });
    await waitFor(() => {
      expect(height()).toHaveDisplayValue('1800');
    });

    fireEvent.change(target, { target: { value: '70' } });
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await screen.findByRole('alert');

    profile = { ...profile, heightCm: 180 };
    await client.invalidateQueries({ queryKey: queryKeys.profile.detail() });

    await waitFor(() => {
      expect(height()).toHaveDisplayValue('180');
    });
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(target).toHaveDisplayValue('70');
  });

  it('shows no error while typing after an invalid save was corrected and saved', async () => {
    await renderProfile();
    const save = screen.getByRole('button', { name: /save profile/i });

    fireEvent.change(height(), { target: { value: '301' } });
    await userEvent.click(save);
    await screen.findByRole('alert');
    fireEvent.change(height(), { target: { value: '181' } });
    await userEvent.click(save);
    await screen.findByText('Profile saved successfully!');

    await userEvent.clear(height());
    await userEvent.type(height(), '301');

    expect(height()).toHaveDisplayValue('301');
    expect(height()).toBeValid();
  });

  it('saves cleared measurements as null', async () => {
    await renderProfile();

    for (const field of [height(), currentWeight(), screen.getByLabelText(/target weight/i)]) {
      await userEvent.clear(field);
    }
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(profile).toMatchObject({
        heightCm: null,
        currentWeightKg: null,
        targetWeightKg: null,
      });
    });
  });

  it('takes weights in lb, stores kg and leaves the untouched one as it was', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weightUnit', 'lb');
    });
    profile = { ...profile, currentWeightKg: 72.46, targetWeightKg: 70 };
    await renderProfile();
    expect(screen.getByLabelText('Current Weight (lb)')).toHaveDisplayValue('159.7');

    fireEvent.change(screen.getByLabelText('Target Weight (lb)'), { target: { value: '150' } });
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(profile.targetWeightKg).toBe(68.04);
    });
    expect(profile.currentWeightKg).toBe(72.46);
    expect(screen.getByLabelText('Target Weight (lb)')).toHaveDisplayValue('150');

    const log = within(screen.getByRole('region', { name: 'log' }));
    await userEvent.type(log.getByLabelText('Weight (lb)'), '160');
    await userEvent.click(log.getByRole('button', { name: /log weight/i }));
    await waitFor(() => {
      expect(profile.currentWeightKg).toBe(72.57);
    });
  });

  it('says the limits in lb', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weightUnit', 'lb');
    });
    await renderProfile();
    const log = within(screen.getByRole('region', { name: 'log' }));

    await userEvent.type(log.getByLabelText('Weight (lb)'), '1323');
    await userEvent.click(log.getByRole('button', { name: /log weight/i }));

    expect(await log.findByRole('alert')).toHaveTextContent(
      /^Weight must be between 2\.3 and 1\s322\.7 lb\.$/,
    );
  });

  it('writes the lb limits and examples with a decimal comma in Polish', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weightUnit', 'lb');
    });
    await renderProfile();
    await act(() => i18n.changeLanguage('pl'));
    try {
      const log = within(screen.getByRole('region', { name: 'log' }));
      expect(log.getByLabelText('Waga (lb)')).toHaveAttribute('placeholder', '166,4');
      expect(screen.getByLabelText('Aktualna waga (lb)')).toHaveAttribute('placeholder', '165,3');
      await userEvent.type(log.getByLabelText('Waga (lb)'), '1323');
      fireEvent.submit(log.getByLabelText('Waga (lb)'));
      expect(await log.findByRole('alert')).toHaveTextContent(/2,3–1\s322,7 lb/);

      fireEvent.change(screen.getByLabelText('Aktualna waga (lb)'), { target: { value: '1' } });
      fireEvent.submit(screen.getByLabelText('Aktualna waga (lb)'));
      await waitFor(() => {
        expect(document.getElementById('currentWeight-error')).toHaveTextContent('2,3');
      });
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
  });

  it('saves gender and activity level set back to "—" as null', async () => {
    await renderProfile();

    await userEvent.selectOptions(screen.getByLabelText(/gender/i), '—');
    await userEvent.selectOptions(screen.getByLabelText(/activity level/i), '—');
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(profile).toMatchObject({ gender: null, activityLevel: null });
    });
  });

  it('refreshes the energy figures after a weight is logged or the profile is saved', async () => {
    await renderProfile();
    const bmr = async (value: RegExp) => screen.findByText(value);
    await bmr(/^1[,\s]?080$/);

    await logWeight('90');
    await bmr(/^1[,\s]?090$/);

    fireEvent.change(currentWeight(), { target: { value: '95' } });
    await userEvent.click(screen.getByRole('button', { name: /save profile/i }));
    await bmr(/^1[,\s]?095$/);
  });
});
