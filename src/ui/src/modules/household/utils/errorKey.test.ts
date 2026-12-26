import { describe, expect, it } from 'vitest';

import en from '../locales/en.json';
import pl from '../locales/pl.json';

import { errorKey } from './errorKey';

describe('errorKey', () => {
  it.each(Object.keys(en.errors))('has a text in both languages for household.%s', (name) => {
    expect(errorKey({ code: `household.${name}` })).toBe(`errors.${name}`);
    expect(pl.errors).toHaveProperty(name);
  });

  it.each([undefined, new Error('offline'), { code: 'household.unheard_of' }, { code: 1 }])(
    'falls back when there is no known code: %o',
    (error) => {
      expect(errorKey(error)).toBe('save_error');
      expect(errorKey(error, 'rename_error')).toBe('rename_error');
    },
  );
});
