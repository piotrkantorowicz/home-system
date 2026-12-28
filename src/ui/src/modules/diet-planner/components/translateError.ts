import type { TFunction } from 'i18next';

/**
 * Schema messages are translation keys. They are translated here, at render, so that an
 * error already on screen follows a language change.
 */
export const translateError = (
  t: TFunction,
  error: { message?: string | undefined } | undefined,
  params?: Record<string, number | string>,
) => {
  if (!error?.message) return undefined;
  return params ? t(error.message, params) : t(error.message);
};
