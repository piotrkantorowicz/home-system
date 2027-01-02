import { Input } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { useCategories } from '../hooks/useCategories';
import { amountErrorKey } from '../lib/money';

import type { EnteredAmountCheck } from '../hooks/useEnteredAmountCheck';
import type { ReviewRow } from '../lib/imports';

export interface ForeignAmountProps {
  row: ReviewRow;
  /** The budget's. */
  currency: string;
  check: EnteredAmountCheck;
  onChange: (text: string) => void;
}

/** What a row in another currency cost in the budget's, and what the check of that amount says. */
export function ForeignAmount({ row, currency, check, onChange }: ForeignAmountProps) {
  const { t } = useTranslation('budget');
  const { dayShort } = useFormat();
  const categories = useCategories();
  const id = useId();
  const messageId = useId();
  const refused = check.status === 'refused';

  const message = () => {
    switch (check.status) {
      case 'empty':
        return t('import_row_amount_hint');
      case 'refused':
        return t(amountErrorKey(row.amountText, currency, 'amount_invalid'), { currency });
      case 'checking':
        return t('duplicates_checking');
      case 'failed':
        return t('import_entered_check_failed');
      case 'duplicate':
        return t('import_entered_duplicate', {
          description: check.match.description ?? categories.name(check.match.category),
          day: dayShort(check.match.occurredOn),
        });
      case 'clear':
        return null;
    }
  };

  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 ps-12 @4xl:ps-9">
      <label htmlFor={id} className="text-meta">
        {t('import_row_amount', { currency })}
      </label>
      <Input
        id={id}
        aria-label={t('import_row_amount_for', {
          currency,
          description: row.candidate.description,
        })}
        aria-describedby={messageId}
        aria-invalid={refused}
        className="w-32"
        inputMode="decimal"
        autoComplete="off"
        value={row.amountText}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <p
        id={messageId}
        role="status"
        className={cn('text-meta', refused ? 'text-destructive' : 'text-text-2')}
      >
        {message()}
      </p>
    </div>
  );
}
