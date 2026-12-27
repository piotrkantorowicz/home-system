/** The ids of the removed meal slots the server kept because meals still use them; empty for any other failure. */
export function slotsInUse(error: unknown): string[] {
  const { problem } = error as {
    problem?: { code?: string; errors?: { Slots?: string[] } };
  };
  return problem?.code === 'diet_planner.meal_slot_in_use' ? (problem.errors?.Slots ?? []) : [];
}
