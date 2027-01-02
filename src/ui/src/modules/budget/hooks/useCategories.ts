import { useTranslation } from 'react-i18next';

import { useCategoriesQuery } from '../api/queries';
import { BUILT_IN_CATEGORIES, isBuiltIn } from '../lib/categories';

import type { Category } from '../types';

export interface CategoryOption {
  code: string;
  name: string;
}

/**
 * The budget's categories with the names to show. Until the list is there, or when it cannot be loaded,
 * the built-in ones stand in, so that recording an expense does not depend on it.
 */
export function useCategories() {
  const { t } = useTranslation('budget');
  const query = useCategoriesQuery();
  const all = query.data ?? BUILT_IN_CATEGORIES;
  const find = (code: string) => all.find((c) => c.code === code);
  const nameOf = (category: Category) => category.name ?? t(`categories.${category.code}`);
  /** The household's name, or the translated one of a built-in category. */
  const name = (code: string) => {
    const category = find(code);
    if (category) return nameOf(category);
    if (isBuiltIn(code)) return t(`categories.${code}`);
    return query.isPending ? '' : t('category_unknown');
  };
  /** All categories of an expense, the largest first. */
  const namesOf = (expense: { lines: readonly { category: string }[] }) =>
    expense.lines.map((line) => name(line.category)).join(', ');
  const option = (category: Category): CategoryOption => ({
    code: category.code,
    name: nameOf(category),
  });
  return {
    query,
    find,
    name,
    namesOf,
    /** What can be chosen now. */
    active: all.filter((c) => !c.isArchived).map(option),
    /** Kept on old expenses only. */
    archived: all.filter((c) => c.isArchived).map(option),
  };
}

/** The choices of one field, with the category it holds even when that one was archived since. */
export function withCurrent(
  options: CategoryOption[],
  code: string | undefined,
  name: (code: string) => string,
): CategoryOption[] {
  return code === undefined || options.some((o) => o.code === code)
    ? options
    : [...options, { code, name: name(code) }];
}
