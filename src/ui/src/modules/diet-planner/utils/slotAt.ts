interface Slot {
  id: string;
  /** `HH:mm[:ss]` */
  defaultTime: string;
}

/** The slot that `now` falls in: the latest one that has begun, or the first one before any has. */
export function slotAt(slots: Slot[], now: Date): string | undefined {
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const byTime = slots.toSorted((a, b) => a.defaultTime.localeCompare(b.defaultTime));
  return (byTime.findLast((slot) => slot.defaultTime.slice(0, 5) <= time) ?? byTime[0])?.id;
}
