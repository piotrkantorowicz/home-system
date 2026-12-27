import { expect, it } from 'vitest';

import { errorBody } from './errorBody';

const response = new Response(null, { status: 404 });

it.each([undefined, null, '', 'Not found'])('gives an error for the body %j', (body) => {
  const error = errorBody(body, 'Failed', response);
  expect(error).toBeInstanceOf(Error);
  expect(error).toMatchObject({ message: 'Failed', status: 404 });
});

it('keeps a body that says something', () => {
  const body = { status: 422, errors: { Name: ['taken'] } };
  expect(errorBody(body, 'Failed', response)).toEqual(body);
});

it('adds the status to a body without one', () => {
  expect(errorBody({ errors: {} }, 'Failed', response)).toEqual({ status: 404, errors: {} });
});
