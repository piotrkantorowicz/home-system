import { describe, expect, it } from 'vitest';

import { weightField } from './weightField';

describe('weightField', () => {
  it('fills the field in the chosen unit, with one decimal', () => {
    expect(weightField('lb').toField(72.46)).toBe(159.7);
    expect(weightField('kg').toField(72.46)).toBe(72.5);
  });

  it('gives kilograms with the two decimals the server stores', () => {
    expect(weightField('lb').toKg(160)).toBe(72.57);
    expect(weightField('kg').toKg(80.5)).toBe(80.5);
  });

  it.each(['kg', 'lb'] as const)(
    'keeps a saved weight that still shows in the %s field',
    (unit) => {
      const field = weightField(unit);

      expect(field.toKg(field.toField(72.46), 72.46)).toBe(72.46);
      expect(field.toKg(100, 72.46)).not.toBe(72.46);
    },
  );

  it('shows again what was typed in lb after the server rounded it', () => {
    const field = weightField('lb');

    for (let tenths = 1000; tenths < 4000; tenths += 1) {
      const typed = tenths / 10;
      expect(field.toField(field.toKg(typed))).toBe(typed);
    }
  });

  it('accepts no weight that the server refuses', () => {
    const field = weightField('lb');

    expect(field.range).toEqual({ min: 2.3, max: 1322.7 });
    expect(field.toKg(field.range.min)).toBeGreaterThanOrEqual(1);
    expect(field.toKg(field.range.max)).toBeLessThanOrEqual(600);
    expect(weightField('kg').range).toEqual({ min: 1, max: 600 });
  });
});
