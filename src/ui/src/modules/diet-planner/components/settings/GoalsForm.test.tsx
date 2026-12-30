import { queryKeys } from '@modules/diet-planner/api/queryKeys';
import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { dietPlannerModule } from '../../index';

import { GoalsForm } from './GoalsForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const GOALS_URL = 'http://localhost:5050/api/v1/goals';

let stored: { dailyCalorieTarget: number | null; proteinGrams: number | null };

const goalsBody = () => ({
  id: '55555555-5555-5555-5555-555555555555',
  userId: 'user-1',
  dailyCalorieTarget: stored.dailyCalorieTarget,
  proteinGrams: stored.proteinGrams,
  carbsGrams: null,
  fatGrams: null,
  fiberGrams: null,
  planStartDate: '2026-01-01',
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: null,
});

beforeEach(() => {
  initI18n([dietPlannerModule]);
  stored = { dailyCalorieTarget: 2000, proteinGrams: 100 };
  server.use(
    http.get(GOALS_URL, () => HttpResponse.json(goalsBody())),
    http.put(GOALS_URL, async ({ request }) => {
      stored = (await request.json()) as typeof stored;
      return HttpResponse.json(goalsBody());
    }),
  );
});

async function renderLoadedForm() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = createWrapper(client);
  render(
    <Wrapper>
      <ToastProvider>
        <GoalsForm />
      </ToastProvider>
    </Wrapper>,
  );
  const input = await screen.findByDisplayValue('2000');
  const save = screen.getByRole('button', { name: /save goals/i });
  return { client, input, save };
}

describe('GoalsForm', () => {
  it('keeps an edit savable when the goals query refetches with new server data', async () => {
    const { client, input, save } = await renderLoadedForm();

    await userEvent.clear(input);
    await userEvent.type(input, '1500');

    stored = { dailyCalorieTarget: 2200, proteinGrams: 120 };
    await client.invalidateQueries({ queryKey: queryKeys.goals.detail() });

    // The untouched field picking up the refetch proves the form re-synced.
    await screen.findByDisplayValue('120');
    expect(input).toHaveValue(1500);
    // RHF publishes isDirty a render after the reset paints the new values.
    await waitFor(() => {
      expect(save).toBeEnabled();
    });
  });

  it('keeps the error of an invalid value when newer data arrives, until it is corrected', async () => {
    const { client, input, save } = await renderLoadedForm();

    fireEvent.change(input, { target: { value: '1500' } });
    await userEvent.click(save);
    await screen.findByText('Goals saved successfully!');
    expect(stored.dailyCalorieTarget).toBe(1500);

    fireEvent.change(input, { target: { value: '' } });
    await userEvent.click(save);
    const message = 'Enter your daily calorie target.';
    await screen.findByText(message);

    stored = { ...stored, proteinGrams: 120 };
    await client.invalidateQueries({ queryKey: queryKeys.goals.detail() });

    // The untouched field picking up the refetch proves the form re-synced.
    await screen.findByDisplayValue('120');
    expect(input).toHaveDisplayValue('');
    expect(screen.getByText(message)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: '1600' } });
    await waitFor(() => {
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });
    expect(stored.dailyCalorieTarget).toBe(1500);
  });

  it('drops the error of an untouched field when the server sends a valid value', async () => {
    const { client, input, save } = await renderLoadedForm();
    const protein = screen.getByLabelText(/protein/i);
    stored = { ...stored, dailyCalorieTarget: null };
    await client.invalidateQueries({ queryKey: queryKeys.goals.detail() });
    await waitFor(() => {
      expect(input).toHaveDisplayValue('');
    });

    fireEvent.change(protein, { target: { value: '130' } });
    await userEvent.click(save);
    const message = 'Enter your daily calorie target.';
    await screen.findByText(message);

    stored = { ...stored, dailyCalorieTarget: 2000 };
    await client.invalidateQueries({ queryKey: queryKeys.goals.detail() });

    await waitFor(() => {
      expect(input).toHaveDisplayValue('2000');
    });
    await waitFor(() => {
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    });
    expect(protein).toHaveDisplayValue('130');
  });

  it('shows no error while typing after an invalid save was corrected and saved', async () => {
    const { input, save } = await renderLoadedForm();

    fireEvent.change(input, { target: { value: '20001' } });
    await userEvent.click(save);
    await screen.findByRole('alert');
    fireEvent.change(input, { target: { value: '1500' } });
    await userEvent.click(save);
    await screen.findByText('Goals saved successfully!');

    await userEvent.clear(input);
    await userEvent.type(input, '20001');

    expect(input).toHaveDisplayValue('20001');
    expect(input).toBeValid();
  });

  it('is clean again once a save lands and the goals query refetches', async () => {
    const { input, save } = await renderLoadedForm();

    await userEvent.clear(input);
    await userEvent.type(input, '1500');
    await userEvent.click(save);

    await waitFor(() => {
      expect(stored.dailyCalorieTarget).toBe(1500);
    });
    await waitFor(() => {
      expect(save).toBeDisabled();
    });
    expect(input).toHaveValue(1500);
  });

  it('saves the edited plan start date', async () => {
    const { save } = await renderLoadedForm();

    const date = screen.getByRole('textbox', { name: /plan start date/i });
    await userEvent.clear(date);
    await userEvent.type(date, '2026-01-05');
    await userEvent.click(save);

    await waitFor(() => {
      expect(stored).toMatchObject({ planStartDate: '2026-01-05' });
    });
  });

  it.each([
    ['', /enter a valid plan start date/i],
    ['31.02.2026', /enter a valid plan start date/i],
    ['0202-01-05', /enter a date from 2000/i],
    ['2999-01-05', /enter a date from 2000/i],
  ])('shows an error and saves nothing for the start date "%s"', async (value, message) => {
    const { save } = await renderLoadedForm();

    fireEvent.change(screen.getByRole('textbox', { name: /plan start date/i }), {
      target: { value },
    });
    await userEvent.click(save);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(stored).not.toHaveProperty('planStartDate');
  });

  it.each(['', '31.02.2026'])(
    'asks for a valid date in Polish for the start date "%s"',
    async (value) => {
      await i18next.changeLanguage('pl');
      try {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const Wrapper = createWrapper(client);
        render(
          <Wrapper>
            <ToastProvider>
              <GoalsForm />
            </ToastProvider>
          </Wrapper>,
        );
        await screen.findByDisplayValue('2000');

        fireEvent.change(screen.getByRole('textbox', { name: /data rozpoczęcia planu/i }), {
          target: { value },
        });
        await userEvent.click(screen.getByRole('button', { name: 'Zapisz cele' }));

        expect(
          await screen.findByText('Podaj poprawną datę rozpoczęcia planu.'),
        ).toBeInTheDocument();
      } finally {
        await i18next.changeLanguage('en');
      }
    },
  );

  it('asks for a calorie target instead of saving a cleared one as zero', async () => {
    const { input, save } = await renderLoadedForm();

    await userEvent.clear(input);
    await userEvent.click(save);

    expect(await screen.findByText('Enter your daily calorie target.')).toBeInTheDocument();
    expect(stored).not.toHaveProperty('planStartDate');
  });

  it('saves a cleared macro as null and stays savable', async () => {
    const { input, save } = await renderLoadedForm();
    const protein = screen.getByLabelText(/protein/i);

    await userEvent.clear(protein);
    await userEvent.click(save);

    await waitFor(() => {
      expect(stored).toMatchObject({
        dailyCalorieTarget: 2000,
        proteinGrams: null,
        carbsGrams: null,
        planStartDate: '2026-01-01',
      });
    });
    await waitFor(() => {
      expect(save).toBeDisabled();
    });
    expect(protein).toHaveDisplayValue('');

    await userEvent.clear(input);
    await userEvent.type(input, '0');
    await userEvent.click(save);

    await waitFor(() => {
      expect(stored).toMatchObject({ dailyCalorieTarget: 0, proteinGrams: null });
    });
  });

  // "20e" is not covered here: jsdom has no bad-input state for number fields.
  it.each([
    [/daily calorie target/i, '2000.5'],
    [/protein/i, '12.34'],
  ])('leaves a value off the step of %s to the browser and saves nothing', async (label, value) => {
    const { save } = await renderLoadedForm();
    const field = screen.getByLabelText<HTMLInputElement>(label);

    fireEvent.change(field, { target: { value } });
    await userEvent.click(save);

    expect(field.validity.stepMismatch).toBe(true);
    expect(stored).not.toHaveProperty('planStartDate');
  });
});
