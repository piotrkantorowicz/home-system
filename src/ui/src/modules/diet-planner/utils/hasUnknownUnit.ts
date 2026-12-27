const UNIT_FIELD = /^Ingredients\[\d+\]\.Unit$/;

/**
 * The server answers a recipe with a unit the app does not know with 400 and an `errors` entry for
 * that ingredient's unit. A recipe saved before units were checked can still hold one. The recipe
 * mutations pass the answer on as the error's `cause`.
 */
export function hasUnknownUnit(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const problem = error.cause as { errors?: Record<string, string[]> } | undefined;
  return Object.keys(problem?.errors ?? {}).some((field) => UNIT_FIELD.test(field));
}
