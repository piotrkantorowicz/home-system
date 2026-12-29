import { describe, expect, it } from 'vitest';

import { waterField } from './waterAmount';

describe('waterField', () => {
  it.each(['ml', 'L', 'oz'] as const)('offers no amount in %s that the server refuses', (unit) => {
    const field = waterField(unit);

    expect(field.isValid(field.toMl(String(field.min)))).toBe(true);
    expect(field.isValid(field.toMl(String(field.max)))).toBe(true);
  });

  it.each([
    ['ml', 50],
    ['L', 50],
    ['oz', 30],
  ] as const)('gives one step from an empty field in %s, on minus and on plus', (unit, ml) => {
    const field = waterField(unit);

    expect(field.step(field.toMl(''), -1)).toBe(ml);
    expect(field.step(field.toMl(''), 1)).toBe(ml);
  });

  it('never raises a small amount on minus, and stops at the limits', () => {
    const { step } = waterField('ml');

    expect(step(30, -1)).toBe(30);
    expect(step(80, -1)).toBe(50);
    expect(step(4980, 1)).toBe(5000);
  });

  it.each(['ml', 'L', 'oz'] as const)('never shows more in %s than the field takes', (unit) => {
    const field = waterField(unit);

    expect(field.inUnit(5000)).toBe(field.max);
    expect(Number(field.toText(field.step(5000, 1)))).toBe(field.max);
  });

  it.each(['ml', 'L', 'oz'] as const)('never shows less in %s than the field takes', (unit) => {
    const field = waterField(unit);

    expect(Number(field.toText(field.step(1, -1)))).toBe(field.min);
  });
});
