import { beforeEach, describe, expect, it } from 'vitest';

import { saveReturnUrl, takeReturnUrl } from './returnUrl';

describe('returnUrl', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('returns to the exact address, query and hash included', () => {
    window.history.replaceState({}, '', '/budget/expenses?month=2026-03&tab=a#row-2');
    saveReturnUrl();

    expect(takeReturnUrl()).toBe('/budget/expenses?month=2026-03&tab=a#row-2');
    expect(takeReturnUrl()).toBe('/');
  });

  it.each([
    '//',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/x',
    '/a/..//evil.example',
  ])('never leaves the app for %s', (value) => {
    sessionStorage.setItem('returnUrl', value);

    expect(takeReturnUrl()).toBe('/');
  });
});
