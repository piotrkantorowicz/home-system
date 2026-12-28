import { SETTINGS_HREF } from '@shared/components/layout/navModel';
import { Banner, Button, Card, PageContainer, PageHeader } from '@shared/components/ui';
import { House, UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useHouseholdQuery } from '../api/queries';
import { AddMemberDialog } from '../components/AddMemberDialog';
import { ConfirmHouseholdAction } from '../components/ConfirmHouseholdAction';
import { DepartureNotices } from '../components/DepartureNotices';
import { HouseholdMembers } from '../components/HouseholdMembers';
import { HouseholdNameForm } from '../components/HouseholdNameForm';
import { MyInvitations } from '../components/MyInvitations';
import { PendingInvitations } from '../components/PendingInvitations';
import { TakeoverRequests } from '../components/TakeoverRequests';
import { useHousehold } from '../hooks/useHousehold';

export default function HouseholdPage() {
  const { t } = useTranslation('household');
  const { household, myPersonId, isLoading, isError, refetch } = useHousehold();
  // A second observer: opening the page refetches, so another member's changes show.
  const { data } = useHouseholdQuery();
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  // Tied to its household: the dialog can outlive it while the other queries still reload.
  const [confirm, setConfirm] = useState<{
    kind: 'leave' | 'delete';
    householdId: string;
  } | null>(null);
  const owner = household?.myRole === 'Owner';
  const canAdd = owner || household?.myRole === 'Adult';
  const lastOwner =
    owner && household.members.filter((member) => member.role === 'Owner').length === 1;
  return (
    <PageContainer width="narrow">
      <PageHeader
        title={t('household_nav')}
        subtitle={
          household
            ? t('subtitle_household', { name: household.name, count: household.members.length })
            : t('subtitle')
        }
        actions={
          household && canAdd ? (
            <Button
              ref={addButton}
              size="xl"
              onClick={() => {
                setAdding(true);
              }}
            >
              <UserPlus className="size-4" />
              {t('add_person')}
            </Button>
          ) : undefined
        }
      />
      {isLoading ? (
        <p role="status">{t('loading')}</p>
      ) : isError ? (
        <Banner variant="error" onRetry={refetch} retryLabel={t('retry')}>
          {t('load_error')}
        </Banner>
      ) : !household ? (
        <div className="space-y-6">
          {data?.removedFrom && (
            <Banner variant="warning" className="max-w-xl">
              {t('removed_notice', { name: data.removedFrom })}
            </Banner>
          )}
          <TakeoverRequests />
          <MyInvitations />
          <Card className="max-w-xl space-y-5 p-6">
            <House className="text-foreground size-10" aria-hidden="true" />
            <div>
              <h2 className="text-xl font-semibold">{t('setup_title')}</h2>
              <p className="text-text-2 mt-2 text-sm">{t('setup_description')}</p>
            </div>
            <HouseholdNameForm />
            <p className="border-border border-t pt-4">
              <Link
                to={SETTINGS_HREF}
                className="text-primary focus-visible:ring-ring touch-target relative inline-block rounded text-sm hover:underline focus-visible:ring-2 focus-visible:outline-none"
              >
                {t('appearance_link')}
              </Link>
            </p>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          {owner && household.members.length === 1 && (
            <section className="bg-tint rounded-lg p-6">
              <h2 className="text-xl font-semibold">{t('ready_title')}</h2>
              <p className="text-text-2 mt-2 text-sm">{t('ready_description')}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button
                  onClick={() => {
                    setAdding(true);
                  }}
                >
                  {t('add_someone')}
                </Button>
                <Button asChild variant="outline">
                  <Link to="/diet-planner">{t('continue_diet_planner')}</Link>
                </Button>
              </div>
            </section>
          )}
          <Card className="p-5 md:p-6">
            <h2 className="mb-1 text-lg font-semibold">{t('people')}</h2>
            <HouseholdMembers
              household={household}
              canAdd={canAdd}
              onLeave={() => {
                setConfirm({ kind: 'leave', householdId: household.id });
              }}
            />
          </Card>
          <PendingInvitations id={household.id} owner={owner} />
          {owner && (
            <Card className="p-5 md:p-6">
              <h2 className="mb-3 text-lg font-semibold">{t('name')}</h2>
              <HouseholdNameForm key={household.id} household={household} />
            </Card>
          )}
          <Card className="border-over/40 divide-border divide-y p-0">
            <h2 className="sr-only">{t('membership')}</h2>
            <div className="flex flex-wrap items-center justify-between gap-3 p-5 md:px-6">
              <div className="min-w-0">
                <p className="font-semibold">{t('leave')}</p>
                <p className="text-text-2 text-sm">
                  {lastOwner ? t('last_owner') : t('leave_hint')}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={lastOwner}
                onClick={() => {
                  setConfirm({ kind: 'leave', householdId: household.id });
                }}
              >
                {t('leave')}
              </Button>
            </div>
            {owner && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-5 md:px-6">
                <div className="min-w-0">
                  <p className="font-semibold">{t('delete')}</p>
                  <p className="text-text-2 text-sm">{t('delete_hint')}</p>
                </div>
                <Button
                  variant="outline"
                  className="border-over/50 text-over hover:text-over"
                  onClick={() => {
                    setConfirm({ kind: 'delete', householdId: household.id });
                  }}
                >
                  {t('delete')}
                </Button>
              </div>
            )}
          </Card>
        </div>
      )}
      {adding && household && canAdd && (
        <AddMemberDialog
          id={household.id}
          canInvite={owner}
          fallbackFocus={addButton}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
      {confirm && confirm.householdId === household?.id && (
        <ConfirmHouseholdAction
          title={t(confirm.kind)}
          description={t(`${confirm.kind}_warning`)}
          action={{ kind: confirm.kind, id: confirm.householdId }}
          onClose={() => {
            // Can run late: a dialog opened since stays, even one for the same household.
            setConfirm((current) => (current === confirm ? null : current));
          }}
        >
          {confirm.kind === 'leave' && myPersonId && (
            <DepartureNotices
              personId={myPersonId}
              name={household.members.find((m) => m.personId === myPersonId)?.displayName ?? ''}
              isSelf
            />
          )}
        </ConfirmHouseholdAction>
      )}
    </PageContainer>
  );
}
