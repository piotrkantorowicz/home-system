const LIMITED_FIELD = /^(Name|Servings|Ingredients|Ingredients\[\d+\]\.Amount)$/;

/**
 * The server answers a recipe with a value outside the limits with 400 and an `errors` entry for
 * that field. A recipe saved before a limit existed is refused like this even when nobody changed
 * the value. The recipe mutations pass the answer on as the error's `cause`.
 */
export function breaksRecipeLimit(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const problem = error.cause as { errors?: Record<string, string[]> } | undefined;
  return Object.keys(problem?.errors ?? {}).some((field) => LIMITED_FIELD.test(field));
}
