import { describe, expect, it } from 'vitest';

import { deleteErrorMessage } from './deleteError';

import type { TFunction } from 'i18next';

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${Object.values(values).join()}` : key) as unknown as TFunction;

describe('deleteErrorMessage', () => {
  it('lists the recipes that use a product and counts the rest', () => {
    const error = { errors: { recipes: ['Curry', 'Dal'], more: ['2'] } };
    expect(deleteErrorMessage(error, t, 'en')).toBe(
      'products.delete_in_use Curry, Dal common.in_use_more 2',
    );
  });

  it('lists the planned days of a recipe', () => {
    const message = deleteErrorMessage({ errors: { dates: ['2026-12-24'] } }, t, 'en');
    expect(message).toMatch(/^recipes\.delete_in_use .*24/);
  });

  it('names nothing when every use is hidden, and stays generic for other failures', () => {
    expect(deleteErrorMessage({ errors: { more: ['1'] } }, t, 'en')).toBe(
      'common.in_use common.in_use_more 1',
    );
    expect(deleteErrorMessage(new Error('boom'), t, 'en')).toBe('common.delete_error');
  });

  it('says that the permission is missing', () => {
    expect(deleteErrorMessage({ status: 403 }, t, 'en')).toBe('common.forbidden_action');
  });
});
