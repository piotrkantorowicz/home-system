import {
  Banner,
  Button,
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

import { useSnapshotMutation, useSnapshotsQuery } from '../api/queries';

import { EditBalanceDialog } from './EditBalanceDialog';

import type { Wallet } from '../types';

export interface SnapshotHistoryProps {
  wallet: Wallet;
}

/** The wallet's balances, newest first, with the change from the previous one, deposits taken out. */
export function SnapshotHistory({ wallet }: SnapshotHistoryProps) {
  const { t } = useTranslation('investments');
  const saveErrorText = useSaveErrorText();
  const { money, date: formatDate } = useFormat();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const query = useSnapshotsQuery(wallet.id, page, pageSize);
  const mutation = useSnapshotMutation();
  const [pendingDelete, setPendingDelete] = useState<{ asOf: string; date: string } | null>(null);
  const [editing, setEditing] = useState<NonNullable<typeof query.data>['items'][number] | null>(
    null,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const currency = { currency: wallet.currency };
  const items = query.data?.items ?? [];
  // For a PLN wallet the PLN value only repeats the balance.
  const foreign = wallet.currency !== 'PLN';

  return (
    <section aria-labelledby="history-title" className="space-y-3">
      <h2 ref={heading} tabIndex={-1} id="history-title" className="text-section font-semibold">
        {t('history')}
      </h2>
      {query.isError && (
        <Banner
          variant="error"
          onRetry={() => {
            void query.refetch();
          }}
          retryLabel={t('retry')}
        >
          {t('history_load_error')}
        </Banner>
      )}
      {mutation.isError && (
        <Banner variant="error">{saveErrorText(mutation.error, t('balance_delete_error'))}</Banner>
      )}
      {query.isSuccess && items.length === 0 && (
        <p className="text-muted-foreground">{t('no_balances')}</p>
      )}
      {items.length > 0 && (
        <div className="bg-card overflow-x-auto rounded-lg border">
          {/* Below desktop there is no room for change, PLN and note columns: they move under the date and balance. */}
          <table className="w-full border-collapse text-sm">
            <thead className="bg-tint text-foreground">
              <tr>
                <th
                  scope="col"
                  className="h-11 px-2 text-left text-xs font-semibold uppercase lg:px-4"
                >
                  {t('date')}
                </th>
                <th
                  scope="col"
                  className="h-11 px-2 text-right text-xs font-semibold uppercase lg:px-4"
                >
                  {t('balance')}
                </th>
                <th
                  scope="col"
                  className="h-11 px-4 text-right text-xs font-semibold uppercase max-lg:hidden"
                >
                  {t('change')}
                </th>
                {foreign && (
                  <th
                    scope="col"
                    className="h-11 px-4 text-right text-xs font-semibold uppercase max-lg:hidden"
                  >
                    PLN
                  </th>
                )}
                <th
                  scope="col"
                  className="h-11 px-4 text-left text-xs font-semibold uppercase max-lg:hidden"
                >
                  {t('note')}
                </th>
                <th scope="col" className="w-20">
                  <span className="sr-only">{t('row_actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => {
                const delta = s.change;
                const date = formatDate(s.asOf);
                const signed =
                  delta === null
                    ? null
                    : `${delta.startsWith('-') ? '' : '+'}${money(delta, currency)}`;
                const tone = delta?.startsWith('-') ? 'text-destructive' : 'text-text-2';
                const pln = s.amountPln === null ? null : money(s.amountPln, { currency: 'PLN' });
                return (
                  <tr key={s.asOf} className="border-border border-t">
                    <td className="px-2 py-2 lg:px-4">
                      {date}
                      {s.note && <p className="text-text-2 wrap-anywhere lg:hidden">{s.note}</p>}
                    </td>
                    <td className="tnum px-2 py-2 text-right whitespace-nowrap lg:px-4">
                      {money(s.amount, currency)}
                      {signed !== null && (
                        <p className={cn('text-meta lg:hidden', tone)}>
                          <span className="sr-only">{t('change')} </span>
                          {signed}
                        </p>
                      )}
                      {foreign && (
                        <p className="text-text-2 text-meta lg:hidden">
                          {pln === null ? t('rate_missing_short') : `≈\u00a0${pln}`}
                        </p>
                      )}
                    </td>
                    <td className={cn('tnum px-4 text-right max-lg:hidden', tone)}>
                      {signed ?? '—'}
                    </td>
                    {foreign && (
                      <td className="tnum text-text-2 px-4 text-right max-lg:hidden">
                        {pln ?? (
                          <span title={t('rate_missing')}>
                            —<span className="sr-only">{t('rate_missing')}</span>
                          </span>
                        )}
                      </td>
                    )}
                    <td className="text-text-2 px-4 max-lg:hidden">{s.note}</td>
                    <td className="px-2 whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={mutation.isPending}
                        aria-label={t('edit_balance', { date })}
                        onClick={() => {
                          setEditing(s);
                        }}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={mutation.isPending}
                        aria-label={t('delete_balance', { date })}
                        onClick={() => {
                          setPendingDelete({ asOf: s.asOf, date });
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
        <EditBalanceDialog
          key={editing.asOf}
          wallet={wallet}
          balance={editing}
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
            <DialogTitle>
              {t('delete_balance_confirm_title', { date: pendingDelete?.date })}
            </DialogTitle>
            <DialogDescription>{t('delete_balance_confirm_body')}</DialogDescription>
            {wallet.isArchived && (
              <p className="text-warning text-body">{t('delete_balance_confirm_archived')}</p>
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
                  { kind: 'delete', walletId: wallet.id, asOf: pendingDelete.asOf },
                  {
                    // Deleting the last balance on a later page would leave an empty page.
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
