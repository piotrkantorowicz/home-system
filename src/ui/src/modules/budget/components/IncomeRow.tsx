import { useHousehold } from '@modules/household';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  MoneyText,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { Banknote, Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { Income } from '../types';

interface IncomeRowProps {
  income: Income;
  onCorrect: () => void;
  onVoid: () => void;
}

/** One income: where it came from, who sees it, and a plus before the amount, which no expense has. */
export function IncomeRow({ income, onCorrect, onVoid }: IncomeRowProps) {
  const { t } = useTranslation('budget');
  const fmt = useFormat();
  const { members, myPersonId } = useHousehold();
  const owner = members.find((m) => m.personId === income.ownerPersonId);
  const shared = income.visibility === 'Household';
  const audience = shared
    ? t('income_shared')
    : owner && owner.personId !== myPersonId
      ? t('income_of', { name: owner.displayName })
      : t('income_private');
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-2">
      <Banknote className="text-text-2 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className={cn('text-body font-semibold break-words', income.isVoided && 'line-through')}>
          {income.source}
        </p>
        <p className="text-muted-foreground text-meta flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant={shared ? 'default' : 'outline'}>{audience}</Badge>
          {income.isVoided && <Badge variant="destructive">{t('income_voided_badge')}</Badge>}
          <span>{fmt.date(income.receivedOn)}</span>
          {income.addedByPersonId !== myPersonId && (
            <span>{t('income_added_by', { name: income.addedByDisplayName })}</span>
          )}
          {income.note && <span className="break-words">{income.note}</span>}
        </p>
      </div>
      <span className="text-body shrink-0 font-semibold">
        +<MoneyText amount={income.amount} />
      </span>
      {income.isVoided ? (
        <span className="size-10 shrink-0" />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('income_actions', {
                source: income.source,
                amount: fmt.money(income.amount),
                date: fmt.date(income.receivedOn),
              })}
            >
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onCorrect}>{t('correct')}</DropdownMenuItem>
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={onVoid}>
              {t('void_income')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
