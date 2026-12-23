/** An error carrying the HTTP status, which the query client needs to tell 403/404 apart. */
export function httpError(message: string, response: Response) {
  return Object.assign(new Error(message), { status: response.status });
}
