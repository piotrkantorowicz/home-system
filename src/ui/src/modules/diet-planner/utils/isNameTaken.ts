/** The server answers a taken name with 422 and `errors.Name`; other failures are not about the name. */
export function isNameTaken(error: unknown): boolean {
  const problem = error as { status?: number; errors?: { Name?: string[] } } | null;
  return problem?.status === 422 && !!problem.errors?.Name;
}
