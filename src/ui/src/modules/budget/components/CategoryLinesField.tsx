import { Button, Input, Select } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { Plus, X } from 'lucide-react';
import { useFieldArray, useFormState, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { withCurrent } from '../hooks/useCategories';
import { MAX_LINES, leftToAssign } from '../lib/categoryLines';
import { minorToDecimal } from '../lib/money';

import type { CategoryOption } from '../hooks/useCategories';
import type { CategoryLineText } from '../lib/categoryLines';
import type { Control } from 'react-hook-form';

/** The part of the expense form that this field edits. */
export interface CategoryLinesValues {
  lines: CategoryLineText[];
}

interface CategoryLinesFieldProps {
  control: Control<CategoryLinesValues>;
  options: CategoryOption[];
  categoryName: (code: string) => string;
  /** The expense's amount as an API string, or `null` while it is not a valid one. */
  amount: string | null;
  currency: string;
  /** Ends the split with the category that is left. */
  onSingle: (category: string) => void;
}

/** The categories of a split expense, each with its part of the amount, and what is left to assign. */
export function CategoryLinesField({
  control,
  options,
  categoryName,
  amount,
  currency,
  onSingle,
}: CategoryLinesFieldProps) {
  // React Compiler memoisation breaks react-hook-form's form state (#374, #953).
  'use no memo';
  const { t } = useTranslation('budget');
  const { money } = useFormat();
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const { errors } = useFormState({ control, name: 'lines' });
  const lines = useWatch({ control, name: 'lines' });
  const used = new Set(lines.map((line) => line.category));
  const unused = options.filter((option) => !used.has(option.code));
  const left = leftToAssign(amount, lines, currency);
  const removeAt = (index: number) => {
    const rest = lines.filter((_, i) => i !== index);
    if (rest.length > 1) remove(index);
    else onSingle(rest[0]?.category ?? '');
  };

  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {fields.map((field, index) => {
          const line = lines[index];
          const path = `lines.${String(index) as `${number}`}` as const;
          const name = categoryName(line?.category ?? '');
          const error = errors.lines?.[index];
          const message = error?.category?.message ?? error?.amount?.message;
          const messageId = `expense-line-${field.id}`;
          return (
            <li key={field.id}>
              <div className="flex items-center gap-2">
                <Select
                  aria-label={t('line_category', { number: index + 1 })}
                  className="min-w-0 flex-1"
                  aria-invalid={!!error?.category}
                  aria-describedby={message ? messageId : undefined}
                  {...control.register(`${path}.category`)}
                >
                  {withCurrent(unused, line?.category, categoryName).map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.name}
                    </option>
                  ))}
                </Select>
                <Input
                  aria-label={t('line_amount', { name, currency })}
                  className="w-28 shrink-0 text-right"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-invalid={!!error?.amount}
                  aria-describedby={message ? messageId : undefined}
                  {...control.register(`${path}.amount`)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('line_remove', { name })}
                  onClick={() => {
                    removeAt(index);
                  }}
                >
                  <X className="size-4" />
                </Button>
              </div>
              {message && (
                <p id={messageId} role="alert" className="text-destructive text-label mt-1">
                  {message}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {unused.length > 0 && fields.length < MAX_LINES && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1 max-md:min-h-11"
            onClick={() => {
              append({ category: unused[0]?.code ?? '', amount: '' });
            }}
          >
            <Plus className="size-4" />
            {t('line_add')}
          </Button>
        )}
        <p role="status" className="text-text-2 ms-auto text-sm">
          {left === null
            ? t('lines_need_amount')
            : left === 0
              ? t('lines_complete')
              : t(left > 0 ? 'lines_left' : 'lines_over', {
                  amount: money(minorToDecimal(Math.abs(left)), { currency }),
                })}
        </p>
      </div>
    </div>
  );
}
