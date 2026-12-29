import { dietPlannerModule } from '@modules/diet-planner';
import { usePreferences } from '@shared/hooks/usePreferences';
import i18n, { initI18n } from '@shared/lib/i18n';
import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WaterCustomAmountPopover } from './WaterCustomAmountPopover';

type VolumeUnit = 'ml' | 'L' | 'oz';

function setUnit(unit: VolumeUnit) {
  const { result } = renderHook(() => usePreferences());
  act(() => {
    result.current.set('volumeUnit', unit);
  });
}

describe('WaterCustomAmountPopover, with its texts', () => {
  beforeEach(async () => {
    initI18n([dietPlannerModule]);
    await i18n.changeLanguage('en');
  });

  afterEach(async () => {
    setUnit('ml');
    await i18n.changeLanguage('en');
  });

  it.each([
    ['ml', 5000],
    ['L', 5],
    ['oz', 169],
  ] as const)('adds the largest amount that plus gives in %s', async (unit, shown) => {
    setUnit(unit);
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[4990]} onAdd={onAdd} />);
    await userEvent.click(screen.getByRole('button', { name: 'Other…' }));
    const field = await screen.findByRole('spinbutton', { name: 'Custom amount' });
    await userEvent.click(screen.getByRole('button', { name: /^(4\s990|4\.99|168\.7)$/ }));

    await userEvent.click(screen.getByRole('button', { name: 'Increase amount' }));
    await userEvent.click(screen.getByRole('button', { name: 'Increase amount' }));
    expect(field).toHaveValue(shown);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onAdd).toHaveBeenCalledExactlyOnceWith(5000, undefined);
  });

  it('adds a preset of the largest amount in ounces', async () => {
    setUnit('oz');
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[5000]} onAdd={onAdd} />);
    await userEvent.click(screen.getByRole('button', { name: 'Other…' }));

    await userEvent.click(await screen.findByRole('button', { name: '169' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(onAdd).toHaveBeenCalledExactlyOnceWith(5000, undefined);
  });

  it.each([
    ['en', '250.5', 'Enter a whole number of millilitres.'],
    ['pl', '250.5', 'Podaj całkowitą liczbę mililitrów.'],
    ['en', '0.5', 'Enter an amount from 1 to 5 000 ml.'],
    ['pl', '5000.5', 'Podaj ilość od 1 do 5 000 ml.'],
  ])('says in %s why %s ml is refused', async (language, typed, message) => {
    await i18n.changeLanguage(language);
    const onAdd = vi.fn();
    render(<WaterCustomAmountPopover presets={[]} onAdd={onAdd} />);
    await userEvent.click(screen.getByRole('button', { name: i18n.t('hydration.custom_trigger') }));
    const field = await screen.findByRole('spinbutton');

    await userEvent.clear(field);
    await userEvent.type(field, `${typed}{Enter}`);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(onAdd).not.toHaveBeenCalled();
  });
});
