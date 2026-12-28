import { Button, SegmentedControl, Select } from '@shared/components/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { IMPORT_FILTERS } from '../lib/imports';
import { EXPENSE_CATEGORIES } from '../types';

import type { ImportFilter } from '../lib/imports';
import type { ExpenseCategory } from '../types';

const BUTTON = 'max-md:min-h-11 aria-disabled:cursor-default aria-disabled:opacity-50';

export interface ImportToolbarProps {
  filter: ImportFilter;
  /** Rows under each filter; `errors` is offered only while there are some. */
  counts: Record<ImportFilter, number>;
  onFilter: (filter: ImportFilter) => void;
  /** Whether "Select all shown" has a row left to tick, and how many shown rows are ticked. */
  canSelect: boolean;
  selected: number;
  onSelectShown: (selected: boolean) => void;
  onCategory: (category: ExpenseCategory) => void;
}

/** Which rows are shown, and what can be done to all of them at once. */
export function ImportToolbar({
  filter,
  counts,
  onFilter,
  canSelect,
  selected,
  onSelectShown,
  onCategory,
}: ImportToolbarProps) {
  const { t } = useTranslation('budget');
  const [category, setCategory] = useState<ExpenseCategory | ''>('');
  const options = IMPORT_FILTERS.filter((f) => f !== 'errors' || counts.errors > 0).map((f) => ({
    value: f,
    label: t(`import_filter.${f}`, { total: counts[f] }),
  }));

  return (
    <div className="space-y-2">
      <SegmentedControl
        label={t('import_filter_label')}
        options={options}
        value={filter}
        onChange={onFilter}
        className="w-fit"
      />
      <div className="flex flex-wrap items-center gap-2">
        {/* `aria-disabled`, not `disabled`: each of these leaves itself with nothing to do, and a
            disabled button would drop the keyboard's focus. */}
        <Button
          variant="outline"
          size="sm"
          className={BUTTON}
          aria-disabled={!canSelect}
          onClick={() => {
            if (canSelect) onSelectShown(true);
          }}
        >
          {t('import_select_all')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={BUTTON}
          aria-disabled={selected === 0}
          onClick={() => {
            if (selected > 0) onSelectShown(false);
          }}
        >
          {t('import_select_none')}
        </Button>
        {/* Applied by a button: arrowing through a closed list must not change rows. */}
        <Select
          aria-label={t('import_bulk_category')}
          className="w-auto max-w-full"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value as ExpenseCategory | '');
          }}
        >
          <option value="">{t('import_bulk_choose')}</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`categories.${c}`)}
            </option>
          ))}
        </Select>
        <Button
          variant="outline"
          size="sm"
          className={BUTTON}
          aria-disabled={category === '' || selected === 0}
          onClick={() => {
            if (category === '' || selected === 0) return;
            onCategory(category);
            setCategory('');
          }}
        >
          {t('import_bulk_apply', { count: selected })}
        </Button>
      </div>
    </div>
  );
}
