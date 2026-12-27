/** An error carrying the HTTP status, by which the app tells 403/404 apart. */
export function httpError(message: string, response: Pick<Response, 'status'>) {
  return Object.assign(new Error(message), { status: response.status });
}

/** With 403, asking again gives the same answer. */
export function isForbidden(error: unknown) {
  return (error as { status?: unknown } | null | undefined)?.status === 403;
}

/** The text for a refused save: that the permission is missing, or else `fallback`. */
export function saveErrorKey(error: unknown, fallback: string) {
  return isForbidden(error) ? 'common.forbidden_action' : fallback;
}

/** The text for a failed load. `fetch` rejects with a TypeError when no answer came at all. */
export function loadErrorKey(error: unknown) {
  if (isForbidden(error)) return 'common.load_error.forbidden';
  return error instanceof TypeError ? 'common.load_error.connection' : 'common.load_error.server';
}

/** The part of a query result that tells whether its data could not be loaded. */
export interface LoadState {
  isError: boolean;
  isPending: boolean;
  isFetching: boolean;
  isPlaceholderData?: boolean;
  errorUpdateCount?: number;
}

/**
 * True from the first failure until data arrives. `isError` alone is not enough: a retry puts a
 * query without data back to "pending", which would take the error and its button off the screen.
 */
export function loadFailed(query: LoadState) {
  const waiting = query.isPending || query.isPlaceholderData === true;
  return query.isError || (waiting && query.isFetching && (query.errorUpdateCount ?? 0) > 0);
}
