import { __resetPreferences, usePreferences } from '@shared/hooks/usePreferences';
import { initI18n } from '@shared/lib/i18n';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatePicker } from './DatePicker';

async function open(value: string | null, onChange = vi.fn()) {
  render(
    <>
      <span id="label">Day</span>
      <DatePicker labelledBy="label" value={value} onChange={onChange} />
    </>,
  );
  await userEvent.click(screen.getByRole('button'));
}
// The header row is hidden from the accessibility tree: each day button names its own weekday.
const weekdays = () =>
  screen.getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent);
const monthNames = () =>
  Array.from(screen.getAllByRole('combobox')[0]?.querySelectorAll('option') ?? []).map(
    (option) => option.textContent,
  );

describe('DatePicker', () => {
  beforeEach(async () => {
    initI18n([]);
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    act(() => {
      __resetPreferences();
    });
    await i18n.changeLanguage('en');
  });

  it('writes the date, the months and the weekdays in English', async () => {
    await open('2026-12-05');

    expect(screen.getByText('5 Dec 2026')).toBeInTheDocument();
    expect(monthNames()).toContain('December');
    expect(weekdays()).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
    expect(screen.getByRole('button', { name: /\b5 December 2026/ })).toBeInTheDocument();
  });

  it('writes the date, the months and the weekdays in Polish', async () => {
    await i18n.changeLanguage('pl');
    await open('2026-12-05');

    expect(screen.getByText('5 gru 2026')).toBeInTheDocument();
    expect(monthNames()).toContain('grudzień');
    expect(weekdays()[0]).toMatch(/^p/);
    expect(screen.getByRole('button', { name: /\b5 grudnia 2026/ })).toBeInTheDocument();
  });

  it('starts the week on Sunday when Preferences say so', async () => {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('weekStart', 'sunday');
    });
    await open('2026-12-05');

    expect(weekdays()).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
  });

  it('gives back the chosen day as an ISO date, whatever the language', async () => {
    await i18n.changeLanguage('pl');
    const onChange = vi.fn();
    await open('2026-12-05', onChange);

    await userEvent.click(screen.getByRole('button', { name: /22 grudnia 2026/ }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-12-22');
  });

  it('asks for a date in the app language', async () => {
    await i18n.changeLanguage('pl');
    await open(null);

    expect(screen.getByText('Wybierz datę')).toBeInTheDocument();
  });
});
