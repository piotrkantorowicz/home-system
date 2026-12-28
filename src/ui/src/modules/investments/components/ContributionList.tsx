import {
  Banner,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Pagination,
} from '@shared/components/ui';
import { useFormat } from '@shared/hooks/useFormat';
import { useSaveErrorText } from '@shared/hooks/useSaveErrorText';
import { cn } from '@shared/lib/utils';
import { Pencil, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useContributionMutation, useContributionsQuery, useNetWorthQuery } from '../api/queries';
import { change } from '../lib/money';

import { EditContributionDialog } from './EditContributionDialog';
import { Gain } from './Gain';

import type { Contribution, Wallet } from '../types';

export interface ContributionListProps {
  wallet: Wallet;
}

/** The wallet's deposits and withdrawals, newest first, with its invested capital and gain. */
export function ContributionList({ wallet }: ContributionListProps) {
  const { t } = useTranslation('investments');
  const saveErrorText = useSaveErrorText();
  const { money, date: formatDate } = useFormat();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const query = useContributionsQuery(wallet.id, page, pageSize);
  // Invested and gain come from net worth, so they match the dashboard; archived wallets are not in it.
  const netWorth = useNetWorthQuery('household');
  const mutation = useContributionMutation();
  const [pendingDelete, setPendingDelete] = useState<{ id: string; label: string } | null>(null);
  const [editing, setEditing] = useState<Contribution | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const currency = { currency: wallet.currency };
  const items = query.data?.items ?? [];
  const entry = netWorth.data?.wallets.find((w) => w.id === wallet.id);
  const invested = entry?.invested ?? null;
  const balance = entry?.balance ?? null;
  // In the wallet's currency, so currency moves don't count as gain (§14).
  const outdated = entry?.balanceOutdated ?? false;
  const gain = invested === null || balance === null || outdated ? null : change(balance, invested);

  return (
    <section aria-labelledby="contributions-title" className="space-y-3">
      <h2
        ref={heading}
        tabIndex={-1}
        id="contributions-title"
        className="text-section font-semibold"
      >
        {t('contributions')}
      </h2>
      {invested !== null && (
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <p className="text-muted-foreground text-meta">{t('invested')}</p>
            <p className="text-body tnum font-semibold">{money(invested, currency)}</p>
          </div>
          <div>
            <p className="text-muted-foreground text-meta">{t('gain')}</p>
            <p className="text-body font-semibold">
              {outdated ? (
                <span className="text-warning">{t('update_balance_for_gain')}</span>
              ) : gain === null ? (
                '—'
              ) : (
                <Gain amount={gain} currency={wallet.currency} invested={invested} />
              )}
            </p>
          </div>
          {outdated && (
            <p className="text-warning text-meta sm:col-span-2" role="status">
              {t('balance_older_than_contribution')}
            </p>
          )}
        </Card>
      )}
      {query.isError && (
        <Banner
          variant="error"
          onRetry={() => {
            void query.refetch();
          }}
          retryLabel={t('retry')}
        >
          {t('contributions_load_error')}
        </Banner>
      )}
      {mutation.isError && (
        <Banner variant="error">
          {saveErrorText(mutation.error, t('contribution_delete_error'))}
        </Banner>
      )}
      {query.isSuccess && items.length === 0 && (
        <p className="text-muted-foreground">
          {t(wallet.isArchived ? 'no_contributions_archived' : 'no_contributions')}
        </p>
      )}
      {items.length > 0 && (
        <ul className="bg-card divide-border divide-y rounded-lg border">
          {items.map((c) => {
            const date = formatDate(c.date);
            const deposit = c.direction === 'Deposit';
            const label = t('delete_contribution', {
              direction: t(`direction_${c.direction}`),
              date,
            });
            return (
              // Below desktop date stands over direction, with the note on its own line, so delete stays on screen.
              <li
                key={c.id}
                className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-4 py-2 text-sm lg:flex lg:gap-4"
              >
                <span className="col-start-1 row-start-1 lg:w-28 lg:shrink-0">{date}</span>
                <span className="text-text-2 col-start-1 row-start-2 lg:w-24 lg:shrink-0">
                  {t(`direction_${c.direction}`)}
                </span>
                <span
                  className={cn(
                    'tnum col-start-2 row-span-2 row-start-1 text-right lg:w-32 lg:shrink-0',
                    !deposit && 'text-destructive',
                  )}
                >
                  {`${deposit ? '+' : '−'}${money(c.amount, currency)}`}
                </span>
                <span className="text-text-2 col-span-3 row-start-3 min-w-0 wrap-anywhere lg:flex-1 lg:truncate">
                  {c.note}
                </span>
                <div className="col-start-3 row-span-2 row-start-1 flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={mutation.isPending}
                    aria-label={t('edit_contribution', {
                      direction: t(`direction_${c.direction}`),
                      date,
                    })}
                    onClick={() => {
                      setEditing(c);
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={mutation.isPending}
                    aria-label={label}
                    onClick={() => {
                      setPendingDelete({ id: c.id, label });
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {query.data && Number(query.data.totalCount) > pageSize && (
        <Pagination
          page={page}
          pageSize={pageSize}
          totalCount={Number(query.data.totalCount)}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
      {editing && (
        <EditContributionDialog
          key={editing.id}
          wallet={wallet}
          entry={editing}
          fallbackFocus={heading}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('delete_contribution_confirm_title')}</DialogTitle>
            <DialogDescription>{pendingDelete?.label}</DialogDescription>
            {wallet.isArchived && (
              <p className="text-warning text-body">{t('delete_contribution_confirm_archived')}</p>
            )}
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setPendingDelete(null);
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                if (!pendingDelete) return;
                mutation.mutate(
                  { kind: 'delete', walletId: wallet.id, contributionId: pendingDelete.id },
                  {
                    // Deleting the last entry on a later page would leave an empty page.
                    onSuccess: () => {
                      if (items.length === 1 && page > 1) setPage(page - 1);
                    },
                    onSettled: () => {
                      setPendingDelete(null);
                    },
                  },
                );
              }}
            >
              {t('delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
