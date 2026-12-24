import { ToastProvider } from '@shared/context/ToastContext';
import { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { dietPlannerModule } from '../../index';

import { BodyStatsForm } from './BodyStatsForm';
import { DietReminderSettingsForm } from './DietReminderSettingsForm';
import { GoalsForm } from './GoalsForm';
import { HydrationConfigForm } from './HydrationConfigForm';
import { MealScheduleForm } from './MealScheduleForm';
import { WeightLogForm } from './WeightLogForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

// Every form must stay usable after its first save, without a reload (#953).
const FORMS = [
  {
    name: 'goals',
    Form: GoalsForm,
    path: 'goals',
    server: { dailyCalorieTarget: 2000, planStartDate: '2026-01-01' },
    field: /daily calorie target/i,
    loaded: '2000',
    edits: ['1500', '1600'],
    elsewhere: { dailyCalorieTarget: 1800 },
    saved: (value: string) => ({ dailyCalorieTarget: Number(value) }),
  },
  {
    name: 'water target',
    Form: HydrationConfigForm,
    path: 'hydration/config',
    server: { dailyWaterTargetMl: 2100, glassSizeMl: 250, trackWaterIntake: true },
    field: /daily water target/i,
    loaded: '2100',
    edits: ['3000', '3100'],
    elsewhere: { dailyWaterTargetMl: 1900 },
    saved: (value: string) => ({ dailyWaterTargetMl: Number(value) }),
  },
  {
    name: 'reminders',
    Form: DietReminderSettingsForm,
    path: 'diet-reminder-settings',
    server: {
      mealRemindersEnabled: true,
      mealReminderLeadTimeMinutes: 15,
      mealMissedGraceMinutes: 30,
      waterRemindersEnabled: true,
      waterReminderIntervalMinutes: 60,
      waterWindowStart: '07:00:00',
      waterWindowEnd: '22:00:00',
      weeklySummaryEnabled: true,
      weeklySummaryDayOfWeek: 0,
      weeklySummaryTimeOfDay: '08:00:00',
      goalAlertsEnabled: true,
    },
    field: /active from/i,
    loaded: '07:00',
    edits: ['08:00', '09:00'],
    elsewhere: { waterWindowStart: '06:00:00' },
    saved: (value: string) => ({ waterWindowStart: `${value}:00` }),
  },
  {
    name: 'meal schedule',
    Form: MealScheduleForm,
    path: 'meal-schedule',
    server: { slots: [{ id: 'slot-1', name: 'Breakfast', defaultTime: '07:00', sortOrder: 0 }] },
    field: /slot name/i,
    loaded: 'Breakfast',
    edits: ['Brunch', 'Lunch'],
    elsewhere: { slots: [{ id: 'slot-1', name: 'Supper', defaultTime: '07:00', sortOrder: 0 }] },
    saved: (value: string) => ({ slots: [expect.objectContaining({ name: value })] }),
  },
  {
    name: 'profile',
    Form: BodyStatsForm,
    path: 'profile',
    server: { heightCm: 180 },
    field: /height/i,
    loaded: '180',
    edits: ['181', '182'],
    elsewhere: { heightCm: 170 },
    saved: (value: string) => ({ heightCm: Number(value) }),
  },
];

function renderForm(Form: (typeof FORMS)[number]['Form'] | typeof WeightLogForm) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = createWrapper(client);
  render(
    <Wrapper>
      <ToastProvider>
        <Form />
      </ToastProvider>
    </Wrapper>,
  );
  return client;
}

beforeEach(() => {
  initI18n([dietPlannerModule]);
});

describe('settings forms', () => {
  it.each(FORMS)('saves $name twice in a row', async (form) => {
    let stored: object = form.server;
    server.use(
      http.get(`${API}/${form.path}`, () => HttpResponse.json(stored)),
      http.put(`${API}/${form.path}`, async ({ request }) => {
        stored = { ...stored, ...((await request.json()) as object) };
        return HttpResponse.json(stored);
      }),
    );
    renderForm(form.Form);
    await screen.findByDisplayValue(form.loaded);

    for (const value of form.edits) {
      fireEvent.change(screen.getByLabelText(form.field), { target: { value } });
      const save = screen.getByRole('button', { name: /^save/i });
      await waitFor(() => {
        expect(save).toBeEnabled();
      });
      await userEvent.click(save);

      await waitFor(() => {
        expect(stored).toMatchObject(form.saved(value));
      });
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^save/i })).toBeDisabled();
      });
      expect(screen.getByLabelText(form.field)).toHaveDisplayValue(value);
    }
  });

  it.each(FORMS)('keeps an unsaved $name edit when the server data changes', async (form) => {
    let stored: object = form.server;
    server.use(http.get(`${API}/${form.path}`, () => HttpResponse.json(stored)));
    const client = renderForm(form.Form);
    await screen.findByDisplayValue(form.loaded);
    const [typed = ''] = form.edits;
    fireEvent.change(screen.getByLabelText(form.field), { target: { value: typed } });

    stored = { ...stored, ...form.elsewhere };
    await act(() => client.refetchQueries());
    // Observers are told on a timer: without this the assertion runs before the re-render.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(screen.getByLabelText(form.field)).toHaveDisplayValue(typed);
    expect(screen.getByRole('button', { name: /^save/i })).toBeEnabled();
  });

  it.each([
    {
      name: 'water settings',
      Form: HydrationConfigForm,
      path: 'hydration/config',
      hint: /no water settings are saved yet/i,
      saved: { dailyWaterTargetMl: 2500, glassSizeMl: 250, trackWaterIntake: true },
    },
    {
      name: 'reminders',
      Form: DietReminderSettingsForm,
      path: 'diet-reminder-settings',
      hint: /reminders are not set up yet/i,
      saved: { waterRemindersEnabled: true, waterWindowStart: '06:00:00' },
    },
  ])('marks unsaved $name as suggestions that can be saved as they are', async (form) => {
    let stored: object | null = null;
    server.use(
      http.get(`${API}/${form.path}`, () => HttpResponse.json(stored)),
      http.put(`${API}/${form.path}`, async ({ request }) => {
        stored = (await request.json()) as object;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderForm(form.Form);

    expect(await screen.findByText(form.hint)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^save/i }));

    await waitFor(() => {
      expect(stored).toMatchObject(form.saved);
    });
    await waitFor(() => {
      expect(screen.queryByText(form.hint)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /^save/i })).toBeDisabled();
  });

  const RELOADS = FORMS.flatMap((form) =>
    (['pending', 'failing'] as const).flatMap((reload) =>
      [false, true].map((changed) => ({ ...form, reload, changed })),
    ),
  );

  it.each(RELOADS)(
    'keeps the saved $name while the reload is $reload (changed elsewhere: $changed)',
    async (form) => {
      let stored: object = form.server;
      let saved = false;
      server.use(
        http.get(`${API}/${form.path}`, async () => {
          if (!saved) return HttpResponse.json(stored);
          if (form.reload === 'pending') await delay('infinite');
          // With a body: openapi-fetch reports a bodyless error as no error.
          return HttpResponse.json({ title: 'down' }, { status: 500 });
        }),
        http.put(`${API}/${form.path}`, async ({ request }) => {
          stored = { ...stored, ...((await request.json()) as object) };
          saved = true;
          return HttpResponse.json(stored);
        }),
      );
      const client = renderForm(form.Form);
      await screen.findByDisplayValue(form.loaded);
      const [typed = ''] = form.edits;
      fireEvent.change(screen.getByLabelText(form.field), { target: { value: typed } });
      if (form.changed) {
        stored = { ...stored, ...form.elsewhere };
        await act(() => client.refetchQueries());
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      }

      await userEvent.click(screen.getByRole('button', { name: /^save/i }));
      // Not the button: while the reload is pending a hook may still report "saving".
      await waitFor(() => {
        expect(saved).toBe(true);
      });
      await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

      expect(screen.getByLabelText(form.field)).toHaveDisplayValue(typed);
    },
  );

  // The form's refs and values belong to one person: callers key it by personId.
  it('shows the other person their own times when switching right after a save', async () => {
    const slot = (name: string) => ({
      slots: [{ id: name, name, defaultTime: '07:00', sortOrder: 0 }],
    });
    let saved = false;
    const writes: (string | null)[] = [];
    server.use(
      http.get(`${API}/meal-schedule`, async ({ request }) => {
        const person = new URL(request.url).searchParams.get('personId');
        if (person === 'kid-b') return HttpResponse.json(slot('Supper'));
        if (saved) await delay('infinite');
        return HttpResponse.json(slot('Breakfast'));
      }),
      http.put(`${API}/meal-schedule`, ({ request }) => {
        writes.push(new URL(request.url).searchParams.get('personId'));
        saved = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const Wrapper = createWrapper(
      new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    );
    const form = (personId: string) => (
      <Wrapper>
        <ToastProvider>
          <MealScheduleForm key={personId} personId={personId} />
        </ToastProvider>
      </Wrapper>
    );
    const { rerender } = render(form('kid-a'));
    await screen.findByDisplayValue('Breakfast');
    fireEvent.change(screen.getByLabelText(/slot name/i), { target: { value: 'Brunch' } });
    await userEvent.click(screen.getByRole('button', { name: /^save/i }));
    await waitFor(() => {
      expect(saved).toBe(true);
    });

    rerender(form('kid-b'));

    expect(await screen.findByDisplayValue('Supper')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Brunch')).not.toBeInTheDocument();
    expect(writes).toEqual(['kid-a']);
  });

  it('logs two weights in a row', async () => {
    const logged: number[] = [];
    server.use(
      http.post(`${API}/weight-entries`, async ({ request }) => {
        logged.push(((await request.json()) as { weightKg: number }).weightKg);
        return HttpResponse.json({ id: 'entry-1', created: true }, { status: 201 });
      }),
    );
    renderForm(WeightLogForm);

    for (const [index, value] of ['80.5', '79.5'].entries()) {
      const input = screen.getByLabelText(/weight \(kg\)/i);
      await userEvent.type(input, value);
      await userEvent.click(screen.getByRole('button', { name: /log weight/i }));

      await waitFor(() => {
        expect(logged).toHaveLength(index + 1);
      });
      await waitFor(() => {
        expect(input).toHaveDisplayValue('');
      });
    }
    expect(logged).toEqual([80.5, 79.5]);
  });
});
