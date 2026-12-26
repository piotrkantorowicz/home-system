import { loadErrorKey } from '@shared/api/httpError';

import type { TFunction } from 'i18next';

export interface PickedItem {
  /** Empty until an option is picked. */
  id: string;
  name: string;
}

interface SearchState {
  isError: boolean;
  error: unknown;
  isFetching: boolean;
}

/** What the list says when it has no options to show. */
export function searchMessage(
  t: TFunction,
  query: SearchState,
  count: number,
  emptyKey: string,
): string | undefined {
  if (query.isError) return t(loadErrorKey(query.error));
  if (count > 0) return undefined;
  return query.isFetching ? t('common.loading') : t(emptyKey);
}
