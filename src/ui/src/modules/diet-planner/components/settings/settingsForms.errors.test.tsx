import { queryKeys } from '@modules/diet-planner/api/queryKeys';
import { ToastProvider } from '@shared/context/ToastContext';
import i18n, { initI18n } from '@shared/lib/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { dietPlannerModule } from '../../index';

import { DietReminderSettingsForm } from './DietReminderSettingsForm';
import { MealScheduleForm } from './MealScheduleForm';

import { server } from '@/test/mocks/server';
import { createWrapper } from '@/test/utils/queryWrapper';

const API = 'http://localhost:5050/api/v1';

const SLOTS = [
  { id: 'breakfast', name: 'Breakfast', defaultTime: '07:00', sortOrder: 0 },
  { id: 'lunch', name: 'Lunch', defaultTime: '12:00', sortOrder: 1 },
  { id: 'dinner', name: 'Dinner', defaultTime: '18:00', sortOrder: 2 },
];

interface SentSlot {
  id: string | null;
  name: string;
}

/** A server that refuses to remove the slots in `inUse`, and keeps what it accepts. */
function mealScheduleServer(inUse: string[]) {
  const sent: SentSlot[][] = [];
  server.use(
    http.get(`${API}/meal-schedule`, () => HttpResponse.json({ slots: SLOTS })),
    http.put(`${API}/meal-schedule`, async ({ request }) => {
      const { slots } = (await request.json()) as { slots: SentSlot[] };
      sent.push(slots);
      const blocked = inUse.filter((id) => !slots.some((slot) => slot.id === id));
      if (blocked.length === 0) return new HttpResponse(null, { status: 204 });
      return HttpResponse.json(
        {
          status: 422,
          detail: 'Cannot delete a meal slot that has logged entries.',
          code: 'diet_planner.meal_slot_in_use',
          errors: { Slots: blocked },
        },
        { status: 422 },
      );
    }),
  );
  return sent;
}

function renderWithToasts(element: React.ReactElement, client?: QueryClient) {
  const Wrapper = createWrapper(client);
  render(
    <Wrapper>
      <ToastProvider>{element}</ToastProvider>
    </Wrapper>,
  );
}

const slotNames = () =>
  screen.getAllByRole<HTMLInputElement>('textbox').map((input) => input.value);

async function removeSlot(name: string) {
  const index = slotNames().indexOf(name);
  const button = screen.getAllByRole('button', { name: /remove slot|usuń slot/i })[index];
  if (!button) throw new Error(`No slot called ${name}`);
  await userEvent.click(button);
}

beforeEach(() => {
  initI18n([dietPlannerModule]);
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('meal schedule: a slot that is still in use', () => {
  it.each([
    {
      language: 'en',
      save: /save schedule/i,
      reason:
        'Not saved. Meals in the calendar still use: Lunch. Delete or move those meals first.',
    },
    {
      language: 'pl',
      save: /zapisz/i,
      reason:
        'Nie zapisano. Posiłki w kalendarzu nadal używają slotu: Lunch. Najpierw usuń lub przenieś te posiłki.',
    },
  ])('gives the reason in $language and puts the slot back', async ({ language, save, reason }) => {
    await i18n.changeLanguage(language);
    mealScheduleServer(['lunch']);
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');

    await removeSlot('Lunch');
    await userEvent.click(screen.getByRole('button', { name: save }));

    // Once, in the form and not in a toast, which would be gone after a few seconds.
    const message = await screen.findByText(reason);
    expect(message.closest('form')).not.toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(reason);
    expect(screen.queryByText(/logged entries/)).not.toBeInTheDocument();
    expect(slotNames()).toEqual(['Breakfast', 'Lunch', 'Dinner']);
    expect(screen.getByRole('button', { name: save })).toBeDisabled();
  });

  it.each([
    {
      language: 'en',
      save: /save schedule/i,
      reason:
        'Not saved. Meals in the calendar still use: Lunch, Dinner. Delete or move those meals first.',
    },
    {
      language: 'pl',
      save: /zapisz/i,
      reason:
        'Nie zapisano. Posiłki w kalendarzu nadal używają slotów: Lunch, Dinner. Najpierw usuń lub przenieś te posiłki.',
    },
  ])('names two slots in $language', async ({ language, save, reason }) => {
    await i18n.changeLanguage(language);
    mealScheduleServer(['lunch', 'dinner']);
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');

    await removeSlot('Lunch');
    await removeSlot('Dinner');
    await userEvent.click(screen.getByRole('button', { name: save }));

    expect(await screen.findByRole('alert')).toHaveTextContent(reason);
  });

  it.each([
    {
      edit: 'a name is typed',
      act: () => userEvent.type(screen.getByDisplayValue('Breakfast'), 'x'),
    },
    {
      edit: 'a slot is added',
      act: () => userEvent.click(screen.getByRole('button', { name: /add slot/i })),
    },
    { edit: 'a slot is removed', act: () => removeSlot('Breakfast') },
  ])('takes the reason away once $edit', async ({ act }) => {
    mealScheduleServer(['lunch']);
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');
    await removeSlot('Lunch');
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));
    await screen.findByText(/still use: Lunch/);

    await act();

    expect(screen.queryByText(/still use: Lunch/)).not.toBeInTheDocument();
  });

  it('keeps the other edits, and brings back only the slot in use', async () => {
    const sent = mealScheduleServer(['lunch']);
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');
    fireEvent.change(screen.getByDisplayValue('Breakfast'), { target: { value: 'Brunch' } });

    await removeSlot('Lunch');
    await removeSlot('Dinner');
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));

    await screen.findByText(/still use: Lunch/);
    expect(slotNames()).toEqual(['Brunch', 'Lunch']);

    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));

    await screen.findByText(/meal schedule saved/i);
    expect(sent[1]?.map((slot) => slot.id)).toEqual(['breakfast', 'lunch']);
    expect(screen.queryByText(/still use: Lunch/)).not.toBeInTheDocument();
  });

  it('brings the slot back before the later ones when an earlier one stays removed', async () => {
    const sent = mealScheduleServer(['lunch']);
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');

    await removeSlot('Breakfast');
    await removeSlot('Lunch');
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));

    await screen.findByText(/still use: Lunch/);
    expect(slotNames()).toEqual(['Lunch', 'Dinner']);
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));
    await screen.findByText(/meal schedule saved/i);
    expect(sent[1]?.map((slot) => slot.id)).toEqual(['lunch', 'dinner']);
  });

  it('says so when the returned slot makes one too many', async () => {
    const sent = mealScheduleServer(['lunch']);
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');
    await removeSlot('Lunch');
    for (let count = 2; count < 8; count++) {
      await userEvent.click(screen.getByRole('button', { name: /add slot/i }));
    }
    for (const input of screen.getAllByRole<HTMLInputElement>('textbox')) {
      if (!input.value) fireEvent.change(input, { target: { value: 'Snack' } });
    }

    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));
    await screen.findByText(/still use: Lunch/);
    expect(slotNames()).toHaveLength(9);
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));

    expect(
      await screen.findByText('There can be at most 8 meal slots. Remove one.'),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(1);

    await removeSlot('Snack');
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));

    await screen.findByText(/meal schedule saved/i);
    expect(screen.queryByText(/at most 8 meal slots/)).not.toBeInTheDocument();
    expect(sent).toHaveLength(2);
  });

  it('keeps the general message for any other failure', async () => {
    server.use(
      http.get(`${API}/meal-schedule`, () => HttpResponse.json({ slots: SLOTS })),
      http.put(`${API}/meal-schedule`, () =>
        HttpResponse.json({ detail: 'database is down' }, { status: 500 }),
      ),
    );
    renderWithToasts(<MealScheduleForm />);
    await screen.findByDisplayValue('Lunch');

    await removeSlot('Lunch');
    await userEvent.click(screen.getByRole('button', { name: /save schedule/i }));

    expect(
      await screen.findByText('Failed to save meal schedule. Please try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/database is down/)).not.toBeInTheDocument();
    expect(slotNames()).toEqual(['Breakfast', 'Dinner']);
  });
});

const REMINDERS = {
  mealRemindersEnabled: true,
  mealReminderLeadTimeMinutes: 15,
  mealMissedGraceMinutes: 30,
  waterRemindersEnabled: true,
  waterReminderIntervalMinutes: 60,
  waterWindowStart: '07:00:00',
  waterWindowEnd: '21:00:00',
  weeklySummaryEnabled: true,
  weeklySummaryDayOfWeek: 0,
  weeklySummaryTimeOfDay: '09:30:00',
  goalAlertsEnabled: true,
};

async function renderReminders() {
  const writes: unknown[] = [];
  server.use(
    http.get(`${API}/diet-reminder-settings`, () => HttpResponse.json(REMINDERS)),
    http.put(`${API}/diet-reminder-settings`, async ({ request }) => {
      writes.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderWithToasts(<DietReminderSettingsForm />);
  await screen.findByDisplayValue('07:00');
  return writes;
}

const type = (input: HTMLElement, value: string) => {
  fireEvent.change(input, { target: { value } });
};

describe('reminders: a water window that ends the next day', () => {
  it.each([
    {
      language: 'en',
      from: 'Active from',
      until: 'Active until',
      hint: 'Ends the next day, so reminders also come overnight.',
    },
    {
      language: 'pl',
      from: 'Aktywne od',
      until: 'Aktywne do',
      hint: 'Kończy się następnego dnia, więc przypomnienia przychodzą też w nocy.',
    },
  ])('says so in $language, and follows both times', async ({ language, from, until, hint }) => {
    await i18n.changeLanguage(language);
    await renderReminders();
    const start = screen.getByLabelText(from);
    const end = screen.getByLabelText(until);
    expect(screen.queryByText(hint)).not.toBeInTheDocument();

    type(end, '06:00');
    expect(await screen.findByText(hint)).toBeInTheDocument();
    expect(end).toHaveAccessibleDescription(hint);
    expect(end).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    type(start, '05:00');
    await waitFor(() => {
      expect(screen.queryByText(hint)).not.toBeInTheDocument();
    });
    expect(end).not.toHaveAccessibleDescription();
  });

  it('says nothing for equal times or while water reminders are off', async () => {
    await renderReminders();
    const end = screen.getByLabelText('Active until');

    type(end, '07:00');
    expect(screen.queryByText(/ends the next day/i)).not.toBeInTheDocument();

    type(end, '06:00');
    expect(await screen.findByText(/ends the next day/i)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Enable water reminders'));
    expect(screen.queryByText(/ends the next day/i)).not.toBeInTheDocument();
  });
});

describe('reminders: errors next to the field', () => {
  it.each([
    {
      language: 'en',
      from: 'Active from',
      until: 'Active until',
      message: 'The start and the end must be different times.',
    },
    {
      language: 'pl',
      from: 'Aktywne od',
      until: 'Aktywne do',
      message: 'Początek i koniec muszą być o różnych godzinach.',
    },
  ])(
    'explains a window that starts when it ends in $language',
    async ({ language, from, until, message }) => {
      await i18n.changeLanguage(language);
      const writes = await renderReminders();
      type(screen.getByLabelText(from), '22:00');
      type(screen.getByLabelText(until), '22:00');

      await userEvent.click(screen.getByRole('button', { name: /^(save|zapisz)/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByLabelText(until)).toHaveAccessibleDescription(message);
      expect(screen.getByLabelText(until)).toHaveAttribute('aria-invalid', 'true');
      expect(writes).toEqual([]);
    },
  );

  it('takes the message away once the start is moved', async () => {
    await renderReminders();
    type(screen.getByLabelText('Active from'), '21:00');
    await userEvent.click(screen.getByRole('button', { name: /^save/i }));
    await screen.findByRole('alert');

    type(screen.getByLabelText('Active from'), '08:00');

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it.each(['Active from', 'Active until', 'Time of day'])(
    'asks for %s when it is empty',
    async (label) => {
      const writes = await renderReminders();
      type(screen.getByLabelText(label), '');

      await userEvent.click(screen.getByRole('button', { name: /^save/i }));

      await waitFor(() => {
        expect(screen.getByLabelText(label)).toHaveAccessibleDescription('This field is required.');
      });
      expect(writes).toEqual([]);
    },
  );

  it.each([
    { name: 'that starts when it ends', from: '22:00', until: '22:00' },
    { name: 'without a start', from: '', until: '21:00' },
    { name: 'without an end', from: '07:00', until: '' },
  ])('keeps the saved window over one $name when water is off', async ({ from, until }) => {
    const writes = await renderReminders();
    type(screen.getByLabelText('Active from'), from);
    type(screen.getByLabelText('Active until'), until);
    await userEvent.click(screen.getByRole('checkbox', { name: /water reminders/i }));

    await userEvent.click(screen.getByRole('button', { name: /^save/i }));

    await waitFor(() => {
      expect(writes).toEqual([{ ...REMINDERS, waterRemindersEnabled: false }]);
    });
    expect(await screen.findByDisplayValue('07:00')).toBe(screen.getByLabelText('Active from'));
    expect(screen.getByLabelText('Active until')).toHaveValue('21:00');
  });

  it('saves a window that runs past midnight', async () => {
    const writes = await renderReminders();
    type(screen.getByLabelText('Active from'), '20:00');
    type(screen.getByLabelText('Active until'), '04:00');

    await userEvent.click(screen.getByRole('button', { name: /^save/i }));

    await waitFor(() => {
      expect(writes).toEqual([
        { ...REMINDERS, waterWindowStart: '20:00:00', waterWindowEnd: '04:00:00' },
      ]);
    });
  });

  it('saves a valid new window when water is off', async () => {
    const writes = await renderReminders();
    type(screen.getByLabelText('Active from'), '09:00');
    await userEvent.click(screen.getByRole('checkbox', { name: /water reminders/i }));

    await userEvent.click(screen.getByRole('button', { name: /^save/i }));

    await waitFor(() => {
      expect(writes).toEqual([
        { ...REMINDERS, waterRemindersEnabled: false, waterWindowStart: '09:00:00' },
      ]);
    });
  });

  it('takes the window message away once water is turned off', async () => {
    await renderReminders();
    type(screen.getByLabelText('Active from'), '21:00');
    await userEvent.click(screen.getByRole('button', { name: /^save/i }));
    await screen.findByRole('alert');

    await userEvent.click(screen.getByRole('checkbox', { name: /water reminders/i }));

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('keeps the saved summary time over an empty one when the summary is off', async () => {
    const writes = await renderReminders();
    type(screen.getByLabelText('Time of day'), '');
    await userEvent.click(screen.getByRole('checkbox', { name: /weekly/i }));

    await userEvent.click(screen.getByRole('button', { name: /^save/i }));

    await waitFor(() => {
      expect(writes).toEqual([{ ...REMINDERS, weeklySummaryEnabled: false }]);
    });
    expect(screen.getByLabelText('Time of day')).toHaveValue('09:30');
  });

  it('takes the summary time message away once the summary is turned off', async () => {
    await renderReminders();
    type(screen.getByLabelText('Time of day'), '');
    await userEvent.click(screen.getByRole('button', { name: /^save/i }));
    await screen.findByRole('alert');

    await userEvent.click(screen.getByRole('checkbox', { name: /weekly/i }));

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('asks for every empty time at once', async () => {
    await renderReminders();
    type(screen.getByLabelText('Active from'), '');
    type(screen.getByLabelText('Time of day'), '');

    await userEvent.click(screen.getByRole('button', { name: /^save/i }));

    expect(await screen.findAllByText('This field is required.')).toHaveLength(2);
  });
});

describe('reminders: errors when newer settings arrive', () => {
  async function renderReloadable() {
    let stored = REMINDERS;
    server.use(
      http.get(`${API}/diet-reminder-settings`, () => HttpResponse.json(stored)),
      http.put(`${API}/diet-reminder-settings`, async ({ request }) => {
        stored = (await request.json()) as typeof REMINDERS;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWithToasts(<DietReminderSettingsForm />, client);
    await screen.findByDisplayValue('07:00');
    return {
      start: screen.getByLabelText('Active from'),
      end: screen.getByLabelText('Active until'),
      save: screen.getByRole('button', { name: /^save/i }),
      changeElsewhere: async (change: Partial<typeof REMINDERS>) => {
        stored = { ...stored, ...change };
        await client.invalidateQueries({ queryKey: queryKeys.dietReminderSettings.detail() });
      },
    };
  }

  it('keeps the error of an invalid value until it is corrected', async () => {
    const { start, save, changeElsewhere } = await renderReloadable();
    type(start, '08:00');
    await userEvent.click(save);
    await screen.findByText(/saved/i);
    type(start, '');
    await userEvent.click(save);
    await screen.findByRole('alert');

    await changeElsewhere({ weeklySummaryTimeOfDay: '10:15:00' });

    // The untouched field picking up the refetch proves the form re-synced.
    await screen.findByDisplayValue('10:15');
    expect(start).toHaveDisplayValue('');
    expect(screen.getByRole('alert')).toHaveTextContent('This field is required.');

    type(start, '09:00');
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('drops the error of an untouched field when the server sends a valid value', async () => {
    const { start, end, save, changeElsewhere } = await renderReloadable();
    type(start, '21:00');
    await userEvent.click(save);
    await screen.findByRole('alert');
    expect(end).toHaveAttribute('aria-invalid', 'true');

    await changeElsewhere({ waterWindowEnd: '22:00:00' });

    await screen.findByDisplayValue('22:00');
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(start).toHaveDisplayValue('21:00');
  });

  it('shows no error while editing after an invalid save was corrected and saved', async () => {
    const { start, save, changeElsewhere } = await renderReloadable();
    type(start, '');
    await userEvent.click(save);
    await screen.findByRole('alert');
    type(start, '08:00');
    await userEvent.click(save);
    await screen.findByText(/saved/i);
    await changeElsewhere({ weeklySummaryTimeOfDay: '10:15:00' });
    await screen.findByDisplayValue('10:15');

    type(start, '');
    // Validation is asynchronous: an error would show up a moment later.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(start).toHaveDisplayValue('');
    expect(start).not.toHaveAttribute('aria-invalid');
  });
});
