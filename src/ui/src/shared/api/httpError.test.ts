import { expect, it } from 'vitest';

import { httpError, saveErrorKey } from './httpError';

it.each([
  [403, 'common.forbidden_action'],
  [404, 'save_error'],
  [500, 'save_error'],
])('names the reason of a save refused with %s as %s', (status, key) => {
  expect(saveErrorKey(httpError('Failed', { status }), 'save_error')).toBe(key);
});

it('keeps the usual text when no answer came', () => {
  expect(saveErrorKey(new TypeError('Failed to fetch'), 'save_error')).toBe('save_error');
});
