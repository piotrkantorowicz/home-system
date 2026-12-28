import { describe, expect, it } from 'vitest';

import { slotAt } from './slotAt';

const slots = [
  { id: 'dinner', defaultTime: '18:00:00' },
  { id: 'breakfast', defaultTime: '07:00:00' },
  { id: 'lunch', defaultTime: '12:00:00' },
];
const at = (hour: number) => new Date(2026, 11, 4, hour);

describe('slotAt', () => {
  it('is the latest slot that has begun, whatever their order', () => {
    expect(slotAt(slots, at(7))).toBe('breakfast');
    expect(slotAt(slots, at(15))).toBe('lunch');
    expect(slotAt(slots, at(23))).toBe('dinner');
  });

  it('is the first slot before any has begun', () => {
    expect(slotAt(slots, at(3))).toBe('breakfast');
  });

  it('is undefined without slots', () => {
    expect(slotAt([], at(12))).toBeUndefined();
  });
});
