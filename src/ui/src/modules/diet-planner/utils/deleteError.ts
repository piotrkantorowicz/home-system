import { saveErrorKey } from '@shared/api/httpError';
import { formatDayShort, type Lang } from '@shared/lib/format';

import type { TFunction } from 'i18next';

/** What to tell the user when a delete fails: where the item is still used, if the server says. */
export function deleteErrorMessage(error: unknown, t: TFunction, lang: Lang): string {
  const errors = (
    error as { errors?: { recipes?: string[]; dates?: string[]; more?: string[] } } | null
  )?.errors;
  const recipes = errors?.recipes?.join(', ');
  const dates = errors?.dates?.map((date) => formatDayShort(date, lang)).join(', ');
  const more = errors?.more?.[0];
  if (!recipes && !dates && !more) return t(saveErrorKey(error, 'common.delete_error'));

  const where = recipes
    ? t('products.delete_in_use', { items: recipes })
    : dates
      ? t('recipes.delete_in_use', { items: dates })
      : t('common.in_use');
  return more ? `${where} ${t('common.in_use_more', { count: Number(more) })}` : where;
}
