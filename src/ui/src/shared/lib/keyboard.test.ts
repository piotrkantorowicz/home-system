import { describe, expect, it } from 'vitest';

import { isSubmitEnter } from './keyboard';

describe('isSubmitEnter', () => {
  it('accepts a plain Enter', () => {
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13 }))).toBe(true);
  });

  it('ignores Enter that confirms an IME candidate', () => {
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true }))).toBe(
      false,
    );
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229 }))).toBe(false);
  });

  it('ignores other keys', () => {
    expect(isSubmitEnter(new KeyboardEvent('keydown', { key: 'a' }))).toBe(false);
  });
});
