/**
 * 1-based week of the plan for two calendar dates (`YYYY-MM-DD`); `null` before the start.
 * Counted on UTC midnights, so DST shifts and year boundaries do not move it.
 */
export function planWeek(startDate: string, today: string): number | null {
  const days = (Date.parse(today) - Date.parse(startDate)) / 86_400_000;
  return days >= 0 ? Math.floor(days / 7) + 1 : null;
}
