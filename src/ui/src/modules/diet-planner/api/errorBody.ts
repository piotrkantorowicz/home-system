/** What a refused request throws: its answer body, which the pages read, or an error when it has none. */
export function errorBody(body: unknown, message: string): unknown {
  // openapi-fetch gives '' for an empty body without a Content-Length.
  return body === undefined || body === null || body === '' ? new Error(message) : body;
}
