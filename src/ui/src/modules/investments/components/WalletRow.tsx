import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  StatusPill,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { cn } from '@shared/lib/utils';
import { Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { todayInWarsaw } from '../lib/dates';
import { daysBetween, gainPercent, isStale } from '../lib/netWorth';

import { Gain } from './Gain';

import type { Wallet } from '../types';

export interface WalletRowProps {
  wallet: Wallet;
  /** Owner line for wallets that are not the caller's own; `null` for their own. */
  ownerLabel: string | null;
  /** Gain in PLN from net worth; `null` when the wallet has no contributions or is out of scope. */
  gainPln: string | null;
  /** Money moved after the latest balance, so there is no gain to show until a new one. */
  balanceOutdated: boolean;
  busy: boolean;
  onEdit: () => void;
  /** Asks before archiving. */
  onArchive: () => void;
  onRestore: () => void;
  /** The link to the wallet, for a page that moves the focus to it. */
  linkRef: React.Ref<HTMLAnchorElement>;
}

/** One wallet: name, institution and currency, owner and a private chip, and a ⋯ menu. */
export function WalletRow({
  wallet,
  ownerLabel,
  gainPln,
  balanceOutdated,
  busy,
  onEdit,
  onArchive,
  onRestore,
  linkRef,
}: WalletRowProps) {
  const { t } = useTranslation('investments');
  const { money, number, signed, date: formatDate } = useFormat();
  const meta = [t(`institution_${wallet.institution}`), wallet.currency, ownerLabel].filter(
    Boolean,
  );
  // Deposits and withdrawals are already taken out by the server; `null` from a zero balance.
  const change =
    wallet.changeSincePrevious === null || wallet.previousBalance === null
      ? null
      : gainPercent(wallet.changeSincePrevious, wallet.previousBalance);
  const percent = (value: number) => signed(value, (p) => number(p, { max: 1 }));

  return (
    <li className="bg-card flex items-center gap-3 rounded-lg border p-3">
      <div className="min-w-0 flex-1">
        <div className="text-body flex flex-wrap items-center gap-2 font-semibold break-words">
          <Link
            ref={linkRef}
            to={`/investments/wallets/${wallet.id}`}
            className="min-w-0 wrap-anywhere hover:underline"
          >
            {wallet.name}
          </Link>
          {wallet.visibility === 'Private' && <Badge variant="secondary">{t('private')}</Badge>}
        </div>
        <p className="text-muted-foreground text-meta">{meta.join(' · ')}</p>
      </div>
      {/* The change sits under the balance below desktop, where a column would squeeze the name. */}
      <div className="flex flex-col items-end gap-1 lg:flex-row lg:items-center lg:gap-3">
        <div className="text-right">
          <p className="tnum font-semibold">
            {wallet.latestBalance === null
              ? '—'
              : money(wallet.latestBalance, { currency: wallet.currency })}
          </p>
          {wallet.currency !== 'PLN' && wallet.latestBalancePln !== null && (
            <p className="text-text-2 text-meta tnum">
              ≈&nbsp;{money(wallet.latestBalancePln, { currency: 'PLN' })}
            </p>
          )}
          {gainPln !== null && (
            <p className="text-meta">
              <span className="text-muted-foreground">{t('gain')} </span>
              <Gain amount={gainPln} currency="PLN" />
            </p>
          )}
          {balanceOutdated && (
            <p className="text-warning text-meta">{t('update_balance_for_gain')}</p>
          )}
          {wallet.rateMissing && (
            <p className="text-warning text-meta">{t('rate_missing_short')}</p>
          )}
          {wallet.latestAsOf &&
          !wallet.isArchived &&
          isStale(wallet.latestAsOf, todayInWarsaw()) ? (
            // Narrower on phones only: as the widest line it would break a long word of the name.
            <p className="text-warning text-meta ml-auto max-w-36 sm:max-w-none">
              {t('updated_days_ago', { count: daysBetween(wallet.latestAsOf, todayInWarsaw()) })}
            </p>
          ) : (
            <p className="text-muted-foreground text-meta">
              {wallet.latestAsOf ? formatDate(wallet.latestAsOf) : t('no_balance_yet')}
            </p>
          )}
        </div>
        {/* From `lg` up it is a column, kept when blank so the balances stay aligned. */}
        <div
          className={cn(
            'flex-col items-end gap-0.5 lg:flex lg:w-28',
            change === null ? 'hidden' : 'flex',
          )}
        >
          {change !== null && (
            <>
              <StatusPill
                variant={change > 0 ? 'good' : change < 0 ? 'over' : 'neutral'}
                className="tnum"
              >
                {`${percent(change)}%`}
              </StatusPill>
              <span className="text-muted-foreground text-label max-w-28 text-right sm:max-w-none lg:max-w-28">
                {t('vs_previous_balance')}
              </span>
            </>
          )}
        </div>
      </div>
      {wallet.isArchived ? (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={t('restore_named', { name: wallet.name })}
          onClick={onRestore}
        >
          {t('restore')}
        </Button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('wallet_actions', { name: wallet.name })}
            >
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>{t('edit')}</DropdownMenuItem>
            <DropdownMenuItem disabled={busy} onSelect={onArchive}>
              {t('archive')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
