import { usePreferences } from '@shared/hooks/usePreferences';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, it, expect, vi } from 'vitest';

import { WaterCustomAmountPopover } from './WaterCustomAmountPopover';

const i18n = vi.hoisted(() => ({ language: 'en' }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { min: string; max: string; unit: string }) =>
      opts ? `${key} ${opts.min}–${opts.max} ${opts.unit}` : key,
    i18n,
  }),
}));

describe('WaterCustomAmountPopover', () => {
  it('opens on trigger click and adds the default (330 ml) amount', async () => {
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[]} onAdd={onAdd} />);

    await userEvent.click(screen.getByRole('button', { name: 'hydration.custom_trigger' }));
    await userEvent.click(await screen.findByRole('button', { name: /hydration\.add_btn/i }));

    expect(onAdd).toHaveBeenCalledWith(330, undefined);
  });

  it('steps the amount up and down by 50 ml', async () => {
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[]} onAdd={onAdd} />);

    await userEvent.click(screen.getByRole('button', { name: 'hydration.custom_trigger' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'hydration.custom_step_up_aria' }),
    );
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));

    expect(onAdd).toHaveBeenCalledWith(380, undefined);
  });

  it('selecting a preset overrides the stepper value', async () => {
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[200, 1000]} onAdd={onAdd} />);

    await userEvent.click(screen.getByRole('button', { name: 'hydration.custom_trigger' }));
    await userEvent.click(await screen.findByRole('button', { name: /^1\s000$/ }));
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));

    expect(onAdd).toHaveBeenCalledWith(1000, undefined);
  });

  it('passes a trimmed note through, or undefined when empty', async () => {
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[]} onAdd={onAdd} />);

    await userEvent.click(screen.getByRole('button', { name: 'hydration.custom_trigger' }));
    const noteInput = await screen.findByPlaceholderText('hydration.custom_note_placeholder');
    await userEvent.type(noteInput, '  coffee  ');
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));

    expect(onAdd).toHaveBeenCalledWith(330, 'coffee');
  });

  const amountField = () =>
    screen.findByRole('spinbutton', { name: 'hydration.custom_popover_title' });

  async function openPopover(onAdd = vi.fn(), presets: number[] = []) {
    render(<WaterCustomAmountPopover presets={presets} onAdd={onAdd} />);
    await userEvent.click(screen.getByRole('button', { name: 'hydration.custom_trigger' }));
    return onAdd;
  }

  function setUnit(unit: 'ml' | 'L' | 'oz') {
    const { result } = renderHook(() => usePreferences());
    act(() => {
      result.current.set('volumeUnit', unit);
    });
  }

  afterEach(() => {
    setUnit('ml');
    i18n.language = 'en';
  });

  it('adds an amount that was typed, also with Enter', async () => {
    const onAdd = await openPopover();
    const field = await amountField();

    await userEvent.clear(field);
    await userEvent.type(field, '750{Enter}');

    expect(onAdd).toHaveBeenCalledExactlyOnceWith(750, undefined);
  });

  it.each(['0', '5001', ' '])('refuses the amount "%s" and says what is allowed', async (typed) => {
    const onAdd = await openPopover();
    const field = await amountField();

    await userEvent.clear(field);
    await userEvent.type(field, typed);
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));

    expect(screen.getByRole('alert')).toHaveTextContent('hydration.custom_amount_range');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it.each([
    ['L', '0.75', 750],
    ['oz', '16', 473],
  ] as const)('takes the amount in %s', async (unit, typed, ml) => {
    setUnit(unit);
    const onAdd = await openPopover();
    const field = await amountField();
    expect(field).toHaveAccessibleDescription(unit);

    await userEvent.clear(field);
    await userEvent.type(field, typed);
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));

    expect(onAdd).toHaveBeenCalledExactlyOnceWith(ml, undefined);
  });

  it('adds exactly the preset amount when it is shown rounded', async () => {
    setUnit('oz');
    const onAdd = await openPopover(vi.fn(), [330]);

    await userEvent.click(await screen.findByRole('button', { name: '11.2' }));
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));

    expect(onAdd).toHaveBeenCalledExactlyOnceWith(330, undefined);
  });

  it('writes amounts the Polish way, except in the number input', async () => {
    setUnit('L');
    i18n.language = 'pl';
    await openPopover(vi.fn(), [330]);
    const field = await amountField();

    await userEvent.click(screen.getByRole('button', { name: '0,33' }));
    expect(field).toHaveValue(0.33);

    await userEvent.clear(field);
    await userEvent.click(screen.getByRole('button', { name: /hydration\.add_btn/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('0,001–5 L');
  });

  it('labels the note', async () => {
    await openPopover();

    expect(await screen.findByLabelText('hydration.custom_note_label')).toBeInTheDocument();
  });
});
