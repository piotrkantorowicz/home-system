import { describe, expect, it } from 'vitest';

import { nextFreeSlot } from './nextFreeSlot';

const slots = [
  { id: 'dinner', defaultTime: '18:00:00' },
  { id: 'breakfast', defaultTime: '07:00:00' },
  { id: 'lunch', defaultTime: '12:00:00' },
];
const at = (hour: number) => new Date(2026, 11, 4, hour);
const taken = (...ids: string[]) => ids.map((mealSlotId) => ({ mealSlotId }));

describe('nextFreeSlot', () => {
  it('is the next slot by time, whatever their order', () => {
    expect(nextFreeSlot(slots, [], at(6))).toBe('breakfast');
    expect(nextFreeSlot(slots, [], at(9))).toBe('lunch');
    expect(nextFreeSlot(slots, [], at(12))).toBe('lunch');
  });

  it('skips a slot that has a meal', () => {
    expect(nextFreeSlot(slots, taken('lunch'), at(9))).toBe('dinner');
  });

  it('keeps a slot free that holds only a snack', () => {
    const snack = { mealSlotId: 'lunch', recipeId: null };
    expect(nextFreeSlot(slots, [snack], at(9))).toBe('lunch');
  });

  it('falls back to the latest free slot when the day is over', () => {
    expect(nextFreeSlot(slots, taken('dinner'), at(21))).toBe('lunch');
  });

  it('is undefined when no slot is free', () => {
    expect(nextFreeSlot(slots, taken('breakfast', 'lunch', 'dinner'), at(9))).toBeUndefined();
    expect(nextFreeSlot([], [], at(9))).toBeUndefined();
  });
});
