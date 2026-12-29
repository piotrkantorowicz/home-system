import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { initI18n } from '@shared/lib/i18n';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DateInput } from './DateInput';
import { Field } from './Field';

const onChange = vi.fn();

function Form({ initial, max }: { initial: string; max?: string }) {
  const [day, setDay] = useState(initial);
  return (
    <>
      <Field id="day" label="Day" hint="The day you paid">
        <DateInput
          id="day"
          value={day}
          {...(max ? { max } : {})}
          onChange={(next) => {
            onChange(next);
            setDay(next);
          }}
        />
      </Field>
      <button
        type="button"
        onClick={() => {
          setDay('2026-01-31');
        }}
      >
        Reset
      </button>
    </>
  );
}
const field = () => screen.getByLabelText('Day');

describe('DateInput', () => {
  beforeEach(async () => {
    onChange.mockReset();
    initI18n([]);
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    act(() => {
      __resetPreferences();
    });
    await i18n.changeLanguage('en');
  });

  it.each([
    ['en', '22 Dec 2026'],
    ['pl', '22 gru 2026'],
  ])('writes the date in the app language (%s)', async (language, text) => {
    await i18n.changeLanguage(language);
    render(<Form initial="2026-12-22" />);

    expect(field()).toHaveValue(text);
    expect(field()).toHaveAccessibleDescription('The day you paid');
  });

  it('takes a typed date and writes it out when the person leaves the field', async () => {
    await i18n.changeLanguage('pl');
    render(<Form initial="" />);

    await userEvent.type(field(), '5.12.2026');
    expect(field()).toHaveValue('5.12.2026');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-05');

    await userEvent.tab();
    expect(field()).toHaveValue('5 gru 2026');
  });

  it('gives no date for text that is none, and keeps the text to be corrected', async () => {
    render(<Form initial="2026-12-22" />);

    await userEvent.clear(field());
    await userEvent.type(field(), '31.02.2026');
    await userEvent.tab();

    expect(onChange).toHaveBeenLastCalledWith('');
    expect(field()).toHaveValue('31.02.2026');
  });

  it('does not report a change of the text that leaves the date the same', async () => {
    render(<Form initial="2026-12-22" />);

    await userEvent.type(field(), ' ');

    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue('22 Dec 2026 ');
  });

  it('reports the date again after text that was none', async () => {
    render(<Form initial="2026-12-22" />);

    await userEvent.type(field(), '{Backspace}');
    expect(onChange).toHaveBeenLastCalledWith('');
    await userEvent.type(field(), '6');

    expect(onChange.mock.calls).toEqual([[''], ['2026-12-22']]);
  });

  it.each([
    ['en', 'Open calendar: Day'],
    ['pl', 'Otwórz kalendarz: Day'],
  ])('names the calendar button after its field (%s)', async (language, name) => {
    await i18n.changeLanguage(language);
    render(<Form initial="" />);

    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('names the calendar button plainly without a field around it', () => {
    render(<DateInput aria-label="Day" value="" onChange={onChange} />);

    expect(screen.getByRole('button', { name: 'Open calendar' })).toBeInTheDocument();
  });

  it('shows the date the form sets, over what was typed', async () => {
    render(<Form initial="" />);
    await userEvent.type(field(), 'soon');

    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

    expect(field()).toHaveValue('31 Jan 2026');
  });

  it('picks a day from a calendar in the app language and week start, then closes it', async () => {
    await i18n.changeLanguage('pl');
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weekStart', 'sunday');
    });
    render(<Form initial="2026-12-22" />);
    const button = screen.getByRole('button', { name: 'Otwórz kalendarz: Day' });

    await userEvent.click(button);
    expect(screen.getAllByRole('columnheader', { hidden: true })[0]).toHaveTextContent(/^n/);
    await userEvent.click(screen.getByRole('button', { name: /\b5 grudnia 2026/ }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-12-05');
    expect(field()).toHaveValue('5 gru 2026');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('keeps the date when the chosen day is pressed again', async () => {
    render(<Form initial="2026-12-22" />);

    await userEvent.click(screen.getByRole('button', { name: 'Open calendar: Day' }));
    await userEvent.click(screen.getByRole('button', { name: /22 December 2026/ }));

    expect(field()).toHaveValue('22 Dec 2026');
  });

  it('offers no day after the last one', async () => {
    render(<Form initial="2026-12-22" max="2026-12-22" />);

    await userEvent.click(screen.getByRole('button', { name: 'Open calendar: Day' }));

    expect(screen.getByRole('button', { name: /22 December 2026/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /23 December 2026/ })).toBeDisabled();
  });
});
