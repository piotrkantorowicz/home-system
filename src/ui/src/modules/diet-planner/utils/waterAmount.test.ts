import { describe, expect, it } from 'vitest';

import { waterField } from './waterAmount';

describe('waterField', () => {
  it.each(['ml', 'L', 'oz'] as const)('offers no amount in %s that the server refuses', (unit) => {
    const field = waterField(unit);

    expect(field.isValid(field.toMl(String(field.min)))).toBe(true);
    expect(field.isValid(field.toMl(String(field.max)))).toBe(true);
  });

  it('never raises a small amount on minus, and stops at the limits', () => {
    const { step } = waterField('ml');

    expect(step(30, -1)).toBe(30);
    expect(step(80, -1)).toBe(50);
    expect(step(4980, 1)).toBe(5000);
  });
});
