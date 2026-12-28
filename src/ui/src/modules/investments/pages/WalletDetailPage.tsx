import { useHousehold } from '@modules/household';
import { Banner, Button, Card, EmptyState, PageContainer, PageHeader } from '@shared/components/ui';
import { useToast } from '@shared/context/ToastContext';
import { useFormat } from '@shared/hooks/useFormat';
import { Wallet as WalletIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { errorStatus } from '../api/client';
import { useWalletMutation, useWalletQuery } from '../api/queries';
import { ArchiveWalletDialog } from '../components/ArchiveWalletDialog';
import { ContributionList } from '../components/ContributionList';
import { DeleteWalletDialog } from '../components/DeleteWalletDialog';
import { RecordBalanceForm } from '../components/RecordBalanceForm';
import { RecordContributionForm } from '../components/RecordContributionForm';
import { SnapshotHistory } from '../components/SnapshotHistory';
import { WalletFormDialog } from '../components/WalletFormDialog';

import type { Wallet } from '../types';

export default function WalletDetailPage() {
  const { id = '' } = useParams();
  const [editing, setEditing] = useState<Wallet | null>(null);
  const [deleting, setDeleting] = useState<Wallet | null>(null);

  return (
    <>
      <WalletDetail id={id} onEdit={setEditing} onDelete={setDeleting} />
      {/* Beside the page, not in it: the page is replaced when the wallet can no longer be read, and
          the form has to stay to say what was not saved. */}
      {editing?.id === id && (
        <WalletFormDialog
          key={editing.id}
          wallet={editing}
          onClose={() => {
            // A late save of one wallet must not close the form of another.
            setEditing((current) => (current?.id === editing.id ? null : current));
          }}
        />
      )}
      {deleting?.id === id && (
        <DeleteWalletDialog
          key={deleting.id}
          wallet={deleting}
          onClose={() => {
            setDeleting((current) => (current?.id === deleting.id ? null : current));
          }}
        />
      )}
    </>
  );
}

interface WalletDetailProps {
  id: string;
  onEdit: (wallet: Wallet) => void;
  onDelete: (wallet: Wallet) => void;
}

function WalletDetail({ id, onEdit, onDelete }: WalletDetailProps) {
  const { t } = useTranslation('investments');
  const { money, date: formatDate } = useFormat();
  const toast = useToast();
  const { members, myPersonId } = useHousehold();
  const query = useWalletQuery(id);
  const mutation = useWalletMutation();
  const [archiving, setArchiving] = useState<Wallet | null>(null);
  const breadcrumb = [{ label: t('net_worth'), href: '/investments' }];

  if (query.isPending)
    return (
      <PageContainer width="narrow">
        <PageHeader title={t('wallet')} breadcrumb={[...breadcrumb, { label: t('wallet') }]} />
        <p role="status">{t('loading')}</p>
      </PageContainer>
    );

  if (query.isError)
    return (
      <PageContainer width="narrow">
        <PageHeader title={t('wallet')} breadcrumb={[...breadcrumb, { label: t('wallet') }]} />
        {errorStatus(query.error) === 404 ? (
          <EmptyState
            icon={WalletIcon}
            title={t('wallet_not_found_title')}
            description={t('wallet_not_found_body')}
            action={{ label: t('back_to_net_worth'), href: '/investments' }}
          />
        ) : (
          <Banner
            variant="error"
            onRetry={() => {
              void query.refetch();
            }}
            retryLabel={t('retry')}
          >
            {t('wallet_load_error')}
          </Banner>
        )}
      </PageContainer>
    );

  const wallet = query.data;
  const owner =
    wallet.ownerPersonId === myPersonId
      ? t('you')
      : (members.find((m) => m.personId === wallet.ownerPersonId)?.displayName ?? wallet.ownerName);
  const currency = { currency: wallet.currency };
  const restoreStatus = errorStatus(mutation.error);

  return (
    <PageContainer width="narrow">
      <PageHeader
        title={wallet.name}
        subtitle={[
          t(`kind_${wallet.kind}`),
          t(`institution_${wallet.institution}`),
          t('owned_by', { name: owner }),
          wallet.visibility === 'Private' ? t('private') : null,
          wallet.isArchived ? t('archived') : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        breadcrumb={[...breadcrumb, { label: wallet.name }]}
        actions={
          <>
            <Button
              size="xl"
              variant="outline"
              onClick={() => {
                onEdit(wallet);
              }}
            >
              {t('edit')}
            </Button>
            <Button
              size="xl"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => {
                if (!wallet.isArchived) {
                  mutation.reset();
                  setArchiving(wallet);
                  return;
                }
                mutation.mutate(
                  { kind: 'restore', id: wallet.id },
                  {
                    onSuccess: () => {
                      toast.success(t('wallet_restored'));
                    },
                  },
                );
              }}
            >
              {wallet.isArchived ? t('restore') : t('archive')}
            </Button>
            {wallet.canDelete && (
              <Button
                size="xl"
                variant="outline"
                onClick={() => {
                  onDelete(wallet);
                }}
              >
                {t('delete')}
              </Button>
            )}
          </>
        }
      />
      <div className="space-y-8">
        {mutation.isError && (
          <Banner variant="error">
            {restoreStatus === 403 || restoreStatus === 404
              ? t('wallet_unavailable')
              : t('restore_error')}
          </Banner>
        )}
        {wallet.isArchived && (
          <Banner variant="info">
            {t(wallet.canChangeVisibility ? 'archived_info' : 'archived_info_no_visibility')}
          </Banner>
        )}
        <Card className="space-y-1 p-5">
          <p className="text-muted-foreground text-meta">{t('latest_balance')}</p>
          <p className="text-title tnum font-bold">
            {wallet.latestBalance === null ? '—' : money(wallet.latestBalance, currency)}
          </p>
          <p className="text-text-2 text-meta">
            {wallet.latestAsOf
              ? t('as_of', { date: formatDate(wallet.latestAsOf) })
              : t('no_balance_yet')}
          </p>
          {wallet.currency !== 'PLN' && wallet.latestBalancePln !== null && (
            <p className="text-body tnum">
              ≈&nbsp;{money(wallet.latestBalancePln, { currency: 'PLN' })}
            </p>
          )}
          {wallet.rate && (
            <p className="text-muted-foreground text-meta">
              {t('rate_used', {
                currency: wallet.currency,
                mid: wallet.rate.mid,
                table: wallet.rate.tableNo,
                date: formatDate(wallet.rate.effectiveDate),
              })}
            </p>
          )}
          {wallet.rateMissing && (
            <p className="text-warning text-meta" role="status">
              {t('rate_missing')}
            </p>
          )}
        </Card>
        <RecordBalanceForm key={`balance-${wallet.id}`} wallet={wallet} />
        <SnapshotHistory key={`history-${wallet.id}`} wallet={wallet} />
        <RecordContributionForm key={`contribution-${wallet.id}`} wallet={wallet} />
        <ContributionList key={`contributions-${wallet.id}`} wallet={wallet} />
      </div>
      {archiving?.id === wallet.id && (
        <ArchiveWalletDialog
          wallet={archiving}
          onClose={() => {
            setArchiving((current) => (current?.id === archiving.id ? null : current));
          }}
        />
      )}
    </PageContainer>
  );
}
