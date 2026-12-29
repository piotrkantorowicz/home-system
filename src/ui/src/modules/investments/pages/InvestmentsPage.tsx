import { useHousehold } from '@modules/household';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  PageContainer,
  PageHeader,
  SegmentedControl,
  Skeleton,
} from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { Plus, Wallet as WalletIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';

import { errorStatus } from '../api/client';
import {
  useNetWorthHistoryQuery,
  useNetWorthQuery,
  useWalletMutation,
  useWalletsQuery,
} from '../api/queries';
import { ArchiveWalletDialog } from '../components/ArchiveWalletDialog';
import { KindBreakdown } from '../components/KindBreakdown';
import { NetWorthChart } from '../components/NetWorthChart';
import { NetWorthSummary } from '../components/NetWorthSummary';
import { WalletFormDialog } from '../components/WalletFormDialog';
import { WalletRow } from '../components/WalletRow';
import { HISTORY_RANGES, trimEmpty } from '../lib/netWorth';
import { NET_WORTH_SCOPES, WALLET_KINDS } from '../types';

import type { NetWorthScope, Wallet } from '../types';

export default function InvestmentsPage() {
  const { t } = useTranslation('investments');
  const toast = useToast();
  const { members, myPersonId, myRole } = useHousehold();
  // The API shows a child only their own wallets, so a household total would read as a real 0.
  const adult = myRole === 'Owner' || myRole === 'Adult';
  const query = useWalletsQuery();
  const mutation = useWalletMutation();
  const [editing, setEditing] = useState<Wallet | 'new' | null>(null);
  const [archiving, setArchiving] = useState<Wallet | null>(null);
  // Archiving moves the row, and its menu button, into the collapsed archived list.
  const archivedSummary = useRef<HTMLElement>(null);
  const focusArchived = useRef(false);
  // Restoring takes the row, and its button, out of the archived list.
  const restoringId = useRef<string | null>(null);
  const [params, setParams] = useSearchParams();
  const scope: NetWorthScope = !adult || params.get('scope') === 'mine' ? 'mine' : 'household';
  const netWorth = useNetWorthQuery(scope);
  const range = HISTORY_RANGES.find((r) => r === params.get('range')) ?? '1y';
  const history = useNetWorthHistoryQuery(scope, range);
  const points = trimEmpty(history.data ?? []);

  // Each control owns one URL param; the default value keeps the URL clean.
  const setParam = (key: string, value: string, fallback: string) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === fallback) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const wallets = query.data ?? [];
  const active = wallets.filter((w) => !w.isArchived);
  const archived = wallets.filter((w) => w.isArchived);
  const groups = WALLET_KINDS.map((kind) => ({
    kind,
    rows: active.filter((w) => w.kind === kind),
  })).filter((g) => g.rows.length > 0);

  const ownerLabel = (wallet: Wallet) =>
    wallet.ownerPersonId === myPersonId
      ? null
      : t('owned_by', {
          name:
            members.find((m) => m.personId === wallet.ownerPersonId)?.displayName ??
            wallet.ownerName,
        });

  /** Focuses a wallet just restored, once its row is in the active list. */
  const focusRestored = (wallet: Wallet, link: HTMLAnchorElement | null) => {
    if (!link || wallet.isArchived || restoringId.current !== wallet.id) return;
    restoringId.current = null;
    // Somebody who moved on while the request ran keeps their place.
    if (document.activeElement === document.body) link.focus();
  };

  const restore = (wallet: Wallet) => {
    // Set before the answer: the list can show the restored row before `onSuccess` below runs.
    restoringId.current = wallet.id;
    mutation.mutate(
      { kind: 'restore', id: wallet.id },
      {
        onSuccess: () => {
          toast.success(t('wallet_restored'));
        },
        onError: () => {
          restoringId.current = null;
        },
      },
    );
  };

  const restoreStatus = errorStatus(mutation.error);

  const renderRow = (wallet: Wallet) => (
    <WalletRow
      key={wallet.id}
      wallet={wallet}
      ownerLabel={ownerLabel(wallet)}
      gainPln={netWorth.data?.wallets.find((w) => w.id === wallet.id)?.gainPln ?? null}
      balanceOutdated={
        netWorth.data?.wallets.find((w) => w.id === wallet.id)?.balanceOutdated ?? false
      }
      busy={mutation.isPending}
      onEdit={() => {
        setEditing(wallet);
      }}
      onArchive={() => {
        focusArchived.current = false;
        mutation.reset();
        setArchiving(wallet);
      }}
      onRestore={() => {
        restore(wallet);
      }}
      linkRef={(link) => {
        focusRestored(wallet, link);
      }}
    />
  );

  const addButton = (
    <Button
      size="xl"
      onClick={() => {
        setEditing('new');
      }}
    >
      <Plus className="size-4" />
      {t('add_wallet')}
    </Button>
  );

  return (
    <PageContainer width="narrow">
      <PageHeader
        title={t('net_worth')}
        actions={
          <>
            {active.length > 0 && (
              <Button size="xl" variant="outline" asChild>
                <Link to="/investments/check-in">{t('update_balances')}</Link>
              </Button>
            )}
            {addButton}
          </>
        }
      />
      <div className="space-y-8">
        {adult && (
          <SegmentedControl
            className="w-fit"
            label={t('scope')}
            options={NET_WORTH_SCOPES.map((value) => ({ value, label: t(`scope_${value}`) }))}
            value={scope}
            onChange={(value) => {
              setParam('scope', value, 'household');
            }}
          />
        )}
        {netWorth.isError && (
          <Banner
            variant="error"
            onRetry={() => {
              void netWorth.refetch();
            }}
            retryLabel={t('retry')}
          >
            {t('net_worth_load_error')}
          </Banner>
        )}
        {netWorth.data && (
          <Card className="space-y-6 p-5">
            <NetWorthSummary netWorth={netWorth.data} history={history.data} range={range} />
            <SegmentedControl
              className="w-fit"
              label={t('range')}
              options={HISTORY_RANGES.map((value) => ({ value, label: t(`range_${value}`) }))}
              value={range}
              onChange={(value) => {
                setParam('range', value, '1y');
              }}
            />
            {history.isPending && (
              <Skeleton data-testid="net-worth-chart-loading" className="h-56" />
            )}
            {history.isError && (
              <Banner
                variant="error"
                onRetry={() => {
                  void history.refetch();
                }}
                retryLabel={t('retry')}
              >
                {t('net_worth_history_load_error')}
              </Banner>
            )}
            {points.length > 1 && <NetWorthChart points={points} />}
          </Card>
        )}
        {netWorth.data && (
          <KindBreakdown byKind={netWorth.data.byKind} total={netWorth.data.total} />
        )}
        <h2 className="text-section font-semibold">{t('wallets_title')}</h2>
        {mutation.isError && (
          <Banner variant="error">
            {restoreStatus === 403 || restoreStatus === 404
              ? t('wallet_unavailable')
              : restoreStatus === 409
                ? t('conflict_error')
                : t('restore_error')}
          </Banner>
        )}
        {query.isPending && <p role="status">{t('loading')}</p>}
        {query.isError && (
          <Banner
            variant="error"
            onRetry={() => {
              void query.refetch();
            }}
            retryLabel={t('retry')}
          >
            {t('load_error')}
          </Banner>
        )}
        {query.isSuccess && active.length === 0 && (
          <EmptyState
            icon={WalletIcon}
            title={t('no_wallets_title')}
            description={t('no_wallets_body')}
          />
        )}
        {groups.map(({ kind, rows }) => (
          <section key={kind} aria-labelledby={`kind-${kind}`} className="space-y-3">
            <h3 id={`kind-${kind}`} className="font-semibold">
              {t(`kind_${kind}`)} · {rows.length}
            </h3>
            <ul className="space-y-2">{rows.map(renderRow)}</ul>
          </section>
        ))}
        {archived.length > 0 && (
          <details className="bg-card rounded-lg border p-4">
            <summary ref={archivedSummary} className="cursor-pointer font-semibold">
              {t('archived')} · {archived.length}
            </summary>
            <p className="text-muted-foreground text-meta mt-2">{t('archived_hint')}</p>
            <ul className="mt-3 space-y-2">{archived.map(renderRow)}</ul>
          </details>
        )}
      </div>

      {archiving && (
        <ArchiveWalletDialog
          wallet={archiving}
          onClose={() => {
            setArchiving(null);
          }}
          onArchived={() => {
            focusArchived.current = true;
          }}
          onCloseAutoFocus={(event) => {
            if (!focusArchived.current || !archivedSummary.current) return;
            event.preventDefault();
            archivedSummary.current.focus();
          }}
        />
      )}
      {editing && (
        <WalletFormDialog
          {...(editing === 'new' ? {} : { wallet: editing })}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </PageContainer>
  );
}
