import { useFormat } from '@shared/hooks/useFormat';
import { useTranslation } from 'react-i18next';

import { useExpensesQuery } from '../api/queries';
import { shiftDays } from '../lib/dates';

/** The same window as the preview's own check (`bank-import.md` §4.3). */
const DUPLICATE_WINDOW_DAYS = 2;

export interface EnteredAmountMatchesProps {
  /** API decimal string, in the budget's currency. */
  amount: string;
  occurredOn: string;
}

/** The duplicate check of a row in another currency: the preview could not make it without this amount. */
export function EnteredAmountMatches({ amount, occurredOn }: EnteredAmountMatchesProps) {
  const { t } = useTranslation('budget');
  const { dayShort } = useFormat();
  const query = useExpensesQuery({
    amount,
    from: shiftDays(occurredOn, -DUPLICATE_WINDOW_DAYS),
    to: shiftDays(occurredOn, DUPLICATE_WINDOW_DAYS),
    page: 1,
    pageSize: 1,
  });
  const match = query.data?.items[0];

  return (
    <p role="status" className="text-text-2 text-meta">
      {match &&
        t('import_entered_duplicate', {
          description: match.description ?? t(`categories.${match.category}`),
          day: dayShort(match.occurredOn),
        })}
      {query.isError && t('import_entered_check_failed')}
    </p>
  );
}
