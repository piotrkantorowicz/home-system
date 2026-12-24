import type { TFunction } from 'i18next';

export interface PickedItem {
  /** Empty until an option is picked. */
  id: string;
  name: string;
}

interface SearchState {
  isError: boolean;
  isFetching: boolean;
}

/** What the list says when it has no options to show. */
export function searchMessage(
  t: TFunction,
  query: SearchState,
  count: number,
  emptyKey: string,
): string | undefined {
  if (query.isError) return t('dashboard.data_error');
  if (count > 0) return undefined;
  return query.isFetching ? t('common.loading') : t(emptyKey);
}
