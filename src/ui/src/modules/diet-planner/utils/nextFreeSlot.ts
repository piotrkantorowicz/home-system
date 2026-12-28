interface Slot {
  id: string;
  /** `HH:mm[:ss]` */
  defaultTime: string;
}

/**
 * The slot a new meal of today most likely belongs to: the next one without a planned meal, or the latest
 * free one when all that are still to come are taken. `undefined` when none is free.
 */
export function nextFreeSlot(
  slots: Slot[],
  meals: { mealSlotId: string; recipeId?: string | null }[],
  now: Date,
): string | undefined {
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const free = slots
    .filter((slot) => !meals.some((meal) => meal.mealSlotId === slot.id && meal.recipeId !== null))
    .toSorted((a, b) => a.defaultTime.localeCompare(b.defaultTime));
  return (free.find((slot) => slot.defaultTime.slice(0, 5) >= time) ?? free.at(-1))?.id;
}
