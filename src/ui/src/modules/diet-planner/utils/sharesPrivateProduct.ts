/**
 * The server answers a shared recipe that contains a private product with 400 and
 * `errors.Visibility`; the recipe mutations pass that answer on as the error's `cause`.
 */
export function sharesPrivateProduct(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const problem = error.cause as { errors?: { Visibility?: string[] } } | undefined;
  return !!problem?.errors?.Visibility;
}
