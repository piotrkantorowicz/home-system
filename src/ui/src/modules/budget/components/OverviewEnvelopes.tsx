import { Badge, Button, LimitMeter, MoneyText } from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { ChevronDown, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { limitStatus } from '../lib/limits';
import { minorToDecimal } from '../lib/money';

export interface OverviewEnvelope {
  accountId: string;
  name: string;
  isArchived: boolean;
  spent: string;
  limit: string | null;
}

interface OverviewEnvelopesProps {
  /** Envelopes with something to show, already in order. */
  listed: OverviewEnvelope[];
  /** Envelopes with no spending and no limit, behind a button. */
  empty: OverviewEnvelope[];
  emptyOpen: boolean;
  toggleRef: React.Ref<HTMLButtonElement>;
  onToggleEmpty: () => void;
  onLimit: (accountId: string) => void;
}

/**
 * One list, so a row that changes group keeps its DOM node and the focus on it. It fills two
 * columns row by row, which keeps the reading and tab order the same as what is seen.
 */
export function OverviewEnvelopes({
  listed,
  empty,
  emptyOpen,
  toggleRef,
  onToggleEmpty,
  onLimit,
}: OverviewEnvelopesProps) {
  const { t } = useTranslation('budget');
  const row = (e: OverviewEnvelope) => (
    <EnvelopeCard key={e.accountId} envelope={e} onLimit={onLimit} />
  );

  return (
    <ul className="grid gap-2 lg:grid-cols-2">
      {[
        ...listed.map(row),
        ...(empty.length === 0
          ? []
          : [
              <li key="toggle-empty" className="lg:col-span-2">
                <Button
                  ref={toggleRef}
                  variant="ghost"
                  size="sm"
                  className="gap-1"
                  aria-expanded={emptyOpen}
                  onClick={onToggleEmpty}
                >
                  <ChevronDown
                    className={cn('size-4', emptyOpen && 'rotate-180')}
                    aria-hidden="true"
                  />
                  {t(emptyOpen ? 'hide_empty' : 'show_empty', { count: empty.length })}
                </Button>
              </li>,
              ...(emptyOpen ? empty.map(row) : []),
            ]),
      ]}
    </ul>
  );
}

function EnvelopeCard({
  envelope: e,
  onLimit,
}: {
  envelope: OverviewEnvelope;
  onLimit: (accountId: string) => void;
}) {
  const { t } = useTranslation('budget');
  const { money } = useFormat();
  const status = e.limit === null ? null : limitStatus(e.spent, e.limit);
  const minor = (n: bigint) => money(minorToDecimal(Number(n)));

  return (
    <li className="bg-card min-w-0 space-y-1.5 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 font-semibold break-words">
          {e.name}
          {e.isArchived && (
            <Badge variant="outline" className="ml-2">
              {t('archived')}
            </Badge>
          )}
        </p>
        {!e.isArchived && (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-label={t(e.limit === null ? 'set_limit_named' : 'change_limit_named', {
              name: e.name,
            })}
            onClick={(event) => {
              // Safari does not focus a clicked button, and the dialog returns focus to what had it.
              event.currentTarget.focus();
              onLimit(e.accountId);
            }}
          >
            {t(e.limit === null ? 'set_limit' : 'change_limit')}
          </Button>
        )}
      </div>
      <div className="text-text-2 flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <p>
          {e.limit === null ? (
            <>
              <MoneyText amount={e.spent} /> · {t('no_limit')}
            </>
          ) : (
            t('of_limit', { spent: money(e.spent), limit: money(e.limit) })
          )}
        </p>
        {status && (
          <p
            className={cn(
              (status.isOver || status.isNear) && 'flex items-center gap-1 font-semibold',
              status.isOver && 'text-destructive',
              status.isNear && 'text-warning',
            )}
          >
            {status.isOver ? (
              <>
                <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                {t('over_short', { amount: minor(status.over) })}
              </>
            ) : status.isNear ? (
              <>
                <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                {status.left === 0n
                  ? t('at_limit')
                  : t('near_limit_left', { amount: minor(status.left) })}
              </>
            ) : (
              t('left_short', { amount: minor(status.left) })
            )}
          </p>
        )}
      </div>
      {status && (
        <LimitMeter
          percent={status.percent}
          over={status.isOver}
          near={status.isNear}
          limitAt={status.limitAt}
        />
      )}
      {status && e.isArchived && (
        <p className="text-text-2 text-meta">{t('archived_limit_not_counted')}</p>
      )}
    </li>
  );
}
