import { httpError } from '@shared/api/httpError';

/**
 * What a refused request throws: its answer body, which the pages read, or an error when it has
 * none. Both carry the HTTP status.
 */
export function errorBody(body: unknown, message: string, response: Response): unknown {
  // openapi-fetch gives '' for an empty body without a Content-Length, and the text of one that is not JSON.
  if (typeof body !== 'object' || body === null) return httpError(message, response);
  return { status: response.status, ...body };
}
