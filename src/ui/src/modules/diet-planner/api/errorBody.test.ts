import { expect, it } from 'vitest';

import { errorBody } from './errorBody';

it.each([undefined, null, ''])('gives an error for the empty body %j', (body) => {
  expect(errorBody(body, 'Failed')).toEqual(new Error('Failed'));
});

it('keeps a body that says something', () => {
  const body = { status: 422 };
  expect(errorBody(body, 'Failed')).toBe(body);
});
